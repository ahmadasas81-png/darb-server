const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const cors = require('cors');

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Mock Database (In-Memory for now)
let activeRides = {};
let onlineDrivers = {}; // socketId -> DriverData

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // --- DRIVER EVENTS ---

  socket.on('driver_login', (driverData) => {
    onlineDrivers[socket.id] = { ...driverData, id: socket.id, lat: 0, lng: 0 };
    console.log(`Driver ${driverData.name} is Online`);
    socket.emit('login_success', { message: 'You are now online' });
  });

  socket.on('update_location', (coords) => {
    if (onlineDrivers[socket.id]) {
      onlineDrivers[socket.id].lat = coords.lat;
      onlineDrivers[socket.id].lng = coords.lng;
    }
  });

  // Driver sends an offer to a specific ride
  socket.on('driver_offer', (data) => {
    // data: { rideId, price, timeAwayMinutes }
    const { rideId, price, timeAwayMinutes } = data;
    const ride = activeRides[rideId];

    if (ride) {
      // Construct offer object
      const offer = {
        id: socket.id, // Use socket ID as Offer ID for callbacks
        driverName: onlineDrivers[socket.id]?.name || 'Unknown Driver',
        carModel: onlineDrivers[socket.id]?.carModel || 'Car',
        plateNumber: onlineDrivers[socket.id]?.plateNumber || '---',
        rating: onlineDrivers[socket.id]?.rating || 4.5,
        image: onlineDrivers[socket.id]?.image || '',
        price: price,
        timeAwayMinutes: timeAwayMinutes,
        lat: onlineDrivers[socket.id]?.lat,
        lng: onlineDrivers[socket.id]?.lng
      };

      // Notify the Rider
      io.to(ride.riderId).emit('new_offer', offer);
      console.log(`Offer from ${offer.driverName} sent to Rider ${ride.riderId}`);
    }
  });

  // --- RIDER EVENTS ---

  socket.on('request_ride', (rideRequest) => {
    const rideId = Date.now().toString();

    activeRides[rideId] = {
      id: rideId,
      riderId: socket.id,
      status: 'negotiating',
      ...rideRequest
    };

    console.log(`New Ride Request [${rideId}]: ${rideRequest.destination} for ${rideRequest.price}`);

    // Broadcast to ALL connected drivers
    socket.broadcast.emit('new_ride_request', {
      id: rideId,
      ...rideRequest
    });

    // Confirm to Rider
    socket.emit('ride_created', { rideId });
  });

  socket.on('accept_offer', (data) => {
    const { rideId, driverId } = data; // driverId is the socketId of the driver
    const ride = activeRides[rideId];

    if (ride) {
      ride.status = 'accepted';
      ride.driverId = driverId;

      // Notify the selected Driver
      io.to(driverId).emit('offer_accepted', {
        rideId: rideId,
        riderLocation: ride.allowLocation // Assuming rider sent location
      });

      // Notify other drivers? (Optional: cancel other offers)

      console.log(`Ride ${rideId} assigned to Driver ${driverId}`);
    }
  });

  // --- SIMULATION HELPERS (For testing without real drivers) ---
  socket.on('simulate_offers', (data) => {
    const { rideId } = data;
    console.log('Simulating offers for ride:', rideId);

    const riderSocket = socket.id;

    // Simulate 3 drivers
    setTimeout(() => {
      io.to(riderSocket).emit('new_offer', {
        id: 'sim_1',
        driverName: 'Real Server Driver',
        carModel: 'Kia Rio',
        plateNumber: 'Damascus 999',
        price: data.price + 1000,
        rating: 4.9,
        image: '',
        timeAwayMinutes: 3
      });
    }, 2000);

    setTimeout(() => {
      io.to(riderSocket).emit('new_offer', {
        id: 'sim_2',
        driverName: 'Server Ahmed',
        carModel: 'Hyundai',
        plateNumber: 'Homs 777',
        price: data.price,
        rating: 4.4,
        image: '',
        timeAwayMinutes: 6
      });
    }, 5000);
  });

  // --- STATUS UPDATES (Driver -> Rider) ---
  socket.on('update_status', (data) => {
    // data: { rideId, status }
    const { rideId, status } = data;
    const ride = activeRides[rideId];

    if (ride) {
      console.log(`Ride ${rideId} status update: ${status}`);
      ride.status = status;

      // Notify Rider
      if (ride.riderId) {
        io.to(ride.riderId).emit('ride_status_update', { status: status });
      }
    }
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    delete onlineDrivers[socket.id];
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Real-Time Server running on port ${PORT}`);
});
