const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();

io.on("connection", (socket) => {
  let currentRoom = null;

  socket.on("join-room", (rawRoomName) => {
    const roomName = typeof rawRoomName === "string" ? rawRoomName.trim() : "";
    if (!roomName) {
      socket.emit("invalid-room");
      return;
    }

    if (!rooms.has(roomName)) {
      rooms.set(roomName, new Set());
    }

    const participants = rooms.get(roomName);

    if (participants.size >= 2 && !participants.has(socket.id)) {
      socket.emit("room-full", roomName);
      return;
    }

    currentRoom = roomName;
    participants.add(socket.id);
    socket.join(roomName);

    const otherUsers = [...participants].filter((id) => id !== socket.id);
    socket.emit("room-joined", {
      roomName,
      peers: otherUsers,
      isInitiator: otherUsers.length > 0
    });

    socket.to(roomName).emit("peer-joined", { peerId: socket.id });
  });

  socket.on("signal", ({ to, data }) => {
    if (to) {
      io.to(to).emit("signal", { from: socket.id, data });
    } else if (currentRoom) {
      socket.to(currentRoom).emit("signal", { from: socket.id, data });
    }
  });

  socket.on("leave-room", () => {
    cleanupSocket();
  });

  socket.on("disconnect", () => {
    cleanupSocket();
  });

  function cleanupSocket() {
    if (!currentRoom || !rooms.has(currentRoom)) return;
    const participants = rooms.get(currentRoom);
    participants.delete(socket.id);
    socket.to(currentRoom).emit("peer-disconnected", { peerId: socket.id });

    if (participants.size === 0) {
      rooms.delete(currentRoom);
    }
    currentRoom = null;
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
