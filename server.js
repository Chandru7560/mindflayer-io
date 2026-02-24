const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const { setupDb } = require('./database');

async function startServer() {
    const app = express();
    const server = http.createServer(app);
    const io = new Server(server, {
        cors: {
            origin: '*',
            methods: ['GET', 'POST']
        }
    });

    app.use(cors());
    app.use(express.json());

    const db = await setupDb();

    // ---- Socket.io logic ----
    io.on('connection', (socket) => {
        console.log('Connected:', socket.id);

        socket.on('join_admin', async () => {
            const teams = await db.all('SELECT * FROM teams');
            socket.emit('initial_data', teams);
        });

        socket.on('start_timer', async ({ teamName }) => {
            const startTime = Date.now();
            await db.run(
                'INSERT INTO teams (name, startTime, status) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET startTime = ?, status = ?, elapsedTime = 0',
                [teamName, startTime, 'running', startTime, 'running']
            );
            const team = await db.get('SELECT * FROM teams WHERE name = ?', [teamName]);
            io.emit('timer_started', team);
        });

        socket.on('reset_timer', async ({ teamId }) => {
            await db.run('UPDATE teams SET startTime = NULL, status = "stopped", elapsedTime = 0 WHERE id = ?', [teamId]);
            io.emit('timer_reset', { teamId });
        });

        socket.on('change_time', async ({ teamId, newTime }) => {
            await db.run('UPDATE teams SET startTime = ? WHERE id = ?', [Date.now() - newTime, teamId]);
            const team = await db.get('SELECT * FROM teams WHERE id = ?', [teamId]);
            io.emit('time_changed', team);
        });

        socket.on('remove_player', async ({ teamId }) => {
            await db.run('DELETE FROM teams WHERE id = ?', [teamId]);
            io.emit('player_removed', { teamId });
        });

        socket.on('disconnect', () => {
            console.log('Disconnected:', socket.id);
        });
    });

    // ---- Serve React build in production ----
    const clientDist = path.join(__dirname, 'client', 'dist');
    app.use(express.static(clientDist));
    app.get('*', (req, res) => {
        res.sendFile(path.join(clientDist, 'index.html'));
    });

    const PORT = process.env.PORT || 3001;
    server.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}

startServer();
