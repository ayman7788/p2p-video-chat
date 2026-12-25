const socket = io();

const localVideo = document.getElementById("localVideo");
const remoteVideo = document.getElementById("remoteVideo");
const statusEl = document.getElementById("status");
const errorBox = document.getElementById("errorBox");
const changeRoomBtn = document.getElementById("changeRoomBtn");
const retryMediaBtn = document.getElementById("retryMediaBtn");

const rtcConfig = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

let localStream = null;
let peerConnection = null;
let remotePeerId = null;
let currentRoom = null;

function showError(msg) {
  errorBox.textContent = msg;
  errorBox.style.display = "block";
}

function clearError() {
  errorBox.textContent = "";
  errorBox.style.display = "none";
}

async function initMedia() {
  clearError();
  statusEl.textContent = "Requesting camera and microphone access...";
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: true,
      audio: true
    });
    localVideo.srcObject = localStream;
    promptForRoom();
  } catch (err) {
    const message =
      "Camera and microphone access are required to use this app. Please allow permissions or check your device drivers.";
    statusEl.textContent = "Media access failed.";
    showError(message);
    alert(message);
  }
}

function promptForRoom() {
  let roomName = "";
  while (true) {
    const input = window.prompt("Enter a room name to create or join:");
    if (input === null) {
      alert("A valid room name is required. Please enter a room name.");
      continue;
    }
    roomName = input.trim();
    if (!roomName) {
      alert("Room name cannot be empty or spaces only. Please try again.");
      continue;
    }
    break;
  }

  currentRoom = roomName;
  socket.emit("join-room", roomName);
}

function createPeerConnection(targetPeerId) {
  closePeerConnection();
  remotePeerId = targetPeerId;

  const pc = new RTCPeerConnection(rtcConfig);
  peerConnection = pc;

  if (localStream) {
    localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  }

  pc.ontrack = (event) => {
    if (event.streams && event.streams[0]) {
      remoteVideo.srcObject = event.streams[0];
      statusEl.textContent = `Connected in room: ${currentRoom}`;
    }
  };

  pc.onicecandidate = (event) => {
    if (event.candidate && remotePeerId) {
      socket.emit("signal", {
        to: remotePeerId,
        data: { type: "candidate", candidate: event.candidate }
      });
    }
  };

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
      statusEl.textContent = `Peer disconnected. Waiting for reconnect in "${currentRoom}"...`;
    }
  };

  return pc;
}

function closePeerConnection() {
  if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.close();
    peerConnection = null;
  }
  remoteVideo.srcObject = null;
  remotePeerId = null;
}

socket.on("room-joined", async ({ roomName, peers }) => {
  clearError();
  statusEl.textContent = `Joined room: ${roomName}. Waiting for peer...`;

  if (peers && peers.length > 0) {
    const peerId = peers[0];
    const pc = createPeerConnection(peerId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("signal", {
      to: peerId,
      data: { type: "offer", sdp: pc.localDescription }
    });
  }
});

socket.on("peer-joined", ({ peerId }) => {
  remotePeerId = peerId;
  statusEl.textContent = `Peer joined room: ${currentRoom}. Connecting...`;
});

socket.on("signal", async ({ from, data }) => {
  if (data.type === "offer") {
    const pc = createPeerConnection(from);
    await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("signal", {
      to: from,
      data: { type: "answer", sdp: pc.localDescription }
    });
  } else if (data.type === "answer") {
    if (peerConnection) {
      await peerConnection.setRemoteDescription(new RTCSessionDescription(data.sdp));
    }
  } else if (data.type === "candidate" && data.candidate) {
    if (peerConnection) {
      try {
        await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
      } catch (e) {
        console.error("ICE error:", e);
      }
    }
  }
});

socket.on("peer-disconnected", () => {
  closePeerConnection();
  statusEl.textContent = `Other user disconnected. You can wait or reconnect to "${currentRoom}".`;
});

socket.on("room-full", (roomName) => {
  const msg = `Room "${roomName}" already has 2 people and is full.`;
  showError(msg);
  alert(msg);
  promptForRoom();
});

socket.on("invalid-room", () => {
  promptForRoom();
});

changeRoomBtn.addEventListener("click", () => {
  socket.emit("leave-room");
  closePeerConnection();
  promptForRoom();
});

retryMediaBtn.addEventListener("click", () => {
  initMedia();
});

window.addEventListener("DOMContentLoaded", () => {
  initMedia();
});
