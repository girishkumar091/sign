// client.js
const socket = io();
let myId = null;
let localStream = null;
let pc = null;
let dataChannel = null;

// ✅ Fixed TURN server configuration
const configuration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    {
      urls: "turn:relay1.expressturn.com:3478",
      username: "efKZdHQutd3V5grD0a",
      credential: "rltJvONf6hCR8tFY"
    }
  ]
};

// UI elements
const myIdElem = document.getElementById("myId");
const callToIdInput = document.getElementById("callToId");
const startCallBtn = document.getElementById("startCall");
const hangupBtn = document.getElementById("hangupBtn");
const localVideo = document.getElementById("localVideo");
const remoteVideo = document.getElementById("remoteVideo");
const gestureLog = document.getElementById("gestureLog");

// canvas
const localCanvas = document.getElementById("localCanvas");
const remoteCanvas = document.getElementById("remoteCanvas");
const localCtx = localCanvas.getContext("2d");
const remoteCtx = remoteCanvas.getContext("2d");

// ✅ Wait for MediaPipe to load
let Hands, Camera, drawConnectors, drawLandmarks, HAND_CONNECTIONS;
let mediaPipeLoaded = false;

function loadMediaPipe() {
  return new Promise((resolve) => {
    if (window.Hands && window.Camera && window.drawingUtils) {
      Hands = window.Hands;
      Camera = window.Camera;
      const drawingUtils = window.drawingUtils;
      drawConnectors = drawingUtils.drawConnectors;
      drawLandmarks = drawingUtils.drawLandmarks;
      HAND_CONNECTIONS = window.HAND_CONNECTIONS;
      mediaPipeLoaded = true;
      resolve();
    } else {
      setTimeout(() => loadMediaPipe().then(resolve), 100);
    }
  });
}

// receive your socket id
socket.on("your-id", (id) => {
  myId = id;
  myIdElem.textContent = id;
});

// handle incoming offers
socket.on("offer", async ({ from, offer }) => {
  console.log("Received offer from", from);
  await ensureLocalStream();
  await createPeerConnection(false, from);
  await pc.setRemoteDescription(offer);
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  socket.emit("answer", { to: from, answer });
});

// handle incoming answers
socket.on("answer", async ({ from, answer }) => {
  console.log("Received answer from", from);
  if (pc) await pc.setRemoteDescription(answer);
});

// handle ICE
socket.on("ice-candidate", async ({ from, candidate }) => {
  try { 
    if (pc) await pc.addIceCandidate(candidate); 
  } catch (err) { 
    console.error("Error adding ICE candidate", err); 
  }
});

// peer disconnected
socket.on("peer-disconnected", (id) => {
  gestureLog.innerText += `Peer disconnected: ${id}\n`;
  closeConnection();
});

// start call
startCallBtn.onclick = async () => {
  const target = callToIdInput.value.trim();
  if (!target) return alert("Enter peer ID to call");
  await ensureLocalStream();
  await createPeerConnection(true, target);
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  socket.emit("offer", { to: target, offer });
};

// hang up
hangupBtn.onclick = () => {
  const target = callToIdInput.value.trim();
  closeConnection();
  if (target) socket.emit("hangup", { to: target });
};

// local media
async function ensureLocalStream() {
  if (localStream) return;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ 
      video: { width: 640, height: 480 }, 
      audio: true 
    });
    localVideo.srcObject = localStream;
    
    // ✅ Wait for video dimensions
    await new Promise(resolve => {
      localVideo.onloadedmetadata = () => {
        localCanvas.width = localVideo.videoWidth;
        localCanvas.height = localVideo.videoHeight;
        localCanvas.style.width = '100%';
        localCanvas.style.height = 'auto';
        resolve();
      };
    });
  } catch (err) {
    console.error("Media access error:", err);
    alert("Camera/microphone access denied or not available.");
    throw err;
  }
}

function createPeerConnection(isCaller, targetId) {
  return new Promise((resolve) => {
    pc = new RTCPeerConnection(configuration);

    // ✅ Add local tracks
    if (localStream) {
      localStream.getTracks().forEach(track => {
        pc.addTrack(track, localStream);
      });
    }

    // ✅ Data channel setup
    if (isCaller) {
      dataChannel = pc.createDataChannel("gestures");
      setupDataChannel();
    } else {
      pc.ondatachannel = (event) => {
        dataChannel = event.channel;
        setupDataChannel();
      };
    }

    // ✅ Handle remote stream
    pc.ontrack = (event) => {
      console.log("Received remote track");
      if (event.streams && event.streams[0]) {
        remoteVideo.srcObject = event.streams[0];
        remoteVideo.onloadedmetadata = () => {
          remoteCanvas.width = remoteVideo.videoWidth;
          remoteCanvas.height = remoteVideo.videoHeight;
          remoteCanvas.style.width = '100%';
          remoteCanvas.style.height = 'auto';
        };
      }
    };

    // ✅ ICE candidate handling
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit("ice-candidate", { to: targetId, candidate: event.candidate });
      }
    };

    pc.onconnectionstatechange = () => {
      console.log("Connection state:", pc.connectionState);
      if (["disconnected", "failed", "closed"].includes(pc.connectionState)) {
        closeConnection();
      }
    };

    resolve();
  });
}

// ✅ Fixed DataChannel setup
function setupDataChannel() {
  if (!dataChannel) return;
  
  dataChannel.onopen = () => {
    console.log("DataChannel open");
    gestureLog.innerText += "Data channel connected\n";
  };
  
  dataChannel.onclose = () => {
    console.log("DataChannel closed");
    gestureLog.innerText += "Data channel closed\n";
  };
  
  dataChannel.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg && msg.gesture) {
        const remoteGestureBox = document.getElementById("remoteGestureBox");
        if (remoteGestureBox) {
          remoteGestureBox.textContent = msg.gesture;
          remoteGestureBox.style.opacity = "1";
          remoteGestureBox.style.background = "rgba(0,255,0,0.8)";
          setTimeout(() => (remoteGestureBox.style.opacity = "0.85"), 1200);
        }
        gestureLog.innerText += `Received gesture: ${msg.gesture}\n`;
      }
    } catch (e) {
      console.warn("Invalid gesture message:", ev.data);
    }
  };
}

function closeConnection() {
  if (pc) {
    pc.getSenders().forEach(sender => {
      try {
        if (sender.track) sender.track.stop();
      } catch (e) {}
    });
    pc.close();
    pc = null;
  }
  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }
  localVideo.srcObject = null;
  remoteVideo.srcObject = null;
  dataChannel = null;
  
  // Clear gesture box
  const remoteGestureBox = document.getElementById("remoteGestureBox");
  if (remoteGestureBox) {
    remoteGestureBox.textContent = "Connection ended";
    remoteGestureBox.style.background = "rgba(255,0,0,0.8)";
  }
}

// ✅ Improved MediaPipe Integration
let handsLocal = null;
let localCamera = null;

async function initializeMediaPipe() {
  if (!mediaPipeLoaded) {
    await loadMediaPipe();
  }
  
  if (!handsLocal) {
    handsLocal = new Hands({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
    });
    
    handsLocal.setOptions({
      maxNumHands: 2,
      modelComplexity: 1,
      minDetectionConfidence: 0.7,
      minTrackingConfidence: 0.5
    });
    
    handsLocal.onResults(onHandsResultsLocal);
  }
}

async function startLocalMediaPipe() {
  await initializeMediaPipe();
  
  if (!localVideo || !localVideo.srcObject) {
    console.warn("Local video not ready for MediaPipe");
    return;
  }
  
  try {
    localCamera = new Camera(localVideo, {
      onFrame: async () => {
        if (localVideo && localVideo.videoWidth > 0) {
          await handsLocal.send({ image: localVideo });
        }
      },
      width: 640,
      height: 480
    });
    await localCamera.start();
  } catch (error) {
    console.error("Failed to start local MediaPipe:", error);
  }
}

function onHandsResultsLocal(results) {
  if (!localCtx || !localCanvas) return;
  
  localCtx.save();
  localCtx.clearRect(0, 0, localCanvas.width, localCanvas.height);
  
  if (results.image) {
    localCtx.drawImage(results.image, 0, 0, localCanvas.width, localCanvas.height);
  }
  
  if (results.multiHandLandmarks && mediaPipeLoaded) {
    for (let landmarks of results.multiHandLandmarks) {
      drawConnectors(localCtx, landmarks, HAND_CONNECTIONS, { color: '#00FF00', lineWidth: 2 });
      drawLandmarks(localCtx, landmarks, { color: '#FF0000', lineWidth: 1 });
      
      const gesture = detectSimpleGesture(landmarks);
      if (gesture && dataChannel?.readyState === "open") {
        dataChannel.send(JSON.stringify({ gesture }));
        console.log("Sent gesture:", gesture);
      }
    }
  }
  localCtx.restore();
}

function detectSimpleGesture(landmarks) {
  try {
    const thumbTip = landmarks[4];
    const thumbIp = landmarks[3];
    const indexTip = landmarks[8];
    const indexPip = landmarks[6];
    const middleTip = landmarks[12];
    const middlePip = landmarks[10];
    
    const isThumbUp = thumbTip.y < thumbIp.y;
    const indexExtended = indexTip.y < indexPip.y;
    const middleExtended = middleTip.y < middlePip.y;
    
    if (isThumbUp && !indexExtended && !middleExtended) return "THUMB_UP";
    if (!indexExtended && !middleExtended) return "FIST";
    if (indexExtended && middleExtended) return "PALM_OPEN";
    
    return null;
  } catch (error) {
    console.warn("Gesture detection error:", error);
    return null;
  }
}

// ✅ Override ensureLocalStream to include MediaPipe
const originalEnsureLocal = ensureLocalStream;
ensureLocalStream = async function() {
  await originalEnsureLocal();
  setTimeout(() => {
    try { 
      startLocalMediaPipe(); 
    } catch (e) { 
      console.warn("Could not start local MediaPipe", e); 
    }
  }, 1000);
};

// ✅ Initialize when page loads
window.addEventListener('load', async () => {
  await loadMediaPipe();
  console.log("MediaPipe loaded");
});