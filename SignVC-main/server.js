// server.js
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// serve static frontend
app.use(express.static(path.join(__dirname, "public")));

// Serve the main page
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

io.on("connection", (socket) => {
  console.log("Client connected:", socket.id);

  // send the new client their id
  socket.emit("your-id", socket.id);

  // forward offer to specific socket id
  socket.on("offer", ({ to, offer }) => {
    console.log(`Offer from ${socket.id} -> ${to}`);
    io.to(to).emit("offer", { from: socket.id, offer });
  });

  // forward answer
  socket.on("answer", ({ to, answer }) => {
    console.log(`Answer from ${socket.id} -> ${to}`);
    io.to(to).emit("answer", { from: socket.id, answer });
  });

  // forward ICE candidates
  socket.on("ice-candidate", ({ to, candidate }) => {
    io.to(to).emit("ice-candidate", { from: socket.id, candidate });
  });

  // handle hangup
  socket.on("hangup", ({ to }) => {
    console.log(`Hangup from ${socket.id} -> ${to}`);
    io.to(to).emit("peer-disconnected", socket.id);
  });

  socket.on("disconnect", () => {
    console.log("Client disconnected:", socket.id);
    socket.broadcast.emit("peer-disconnected", socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));