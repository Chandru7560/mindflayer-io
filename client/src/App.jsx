import React, { useState, useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { Play, RotateCcw, Trash2, Shield, Clock, Edit } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

// In production (Render), the backend and frontend share the same origin.
// In local dev, the backend runs separately on port 3001.
const SOCKET_URL = import.meta.env.PROD
  ? window.location.origin
  : 'http://localhost:3001';

const socket = io(SOCKET_URL);


const formatTime = (ms) => {
  if (!ms || ms < 0) return '00:00:00';
  const seconds = Math.floor((ms / 1000) % 60);
  const minutes = Math.floor((ms / (1000 * 60)) % 60);
  const hours = Math.floor(ms / (1000 * 60 * 60));
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
};

// Separate live timer hook that calculates elapsed time every 100ms
function useLiveTime(team) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!team || team.status !== 'running') {
      setElapsed(team?.elapsedTime || 0);
      return;
    }
    const tick = () => setElapsed(Date.now() - team.startTime);
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [team?.startTime, team?.status, team?.elapsedTime]);

  return elapsed;
}

// Particles component rendered once
function Particles() {
  const particles = useRef(
    Array.from({ length: 25 }, (_, i) => ({
      id: i,
      left: `${Math.random() * 100}%`,
      width: `${Math.random() * 5 + 2}px`,
      height: `${Math.random() * 5 + 2}px`,
      duration: `${Math.random() * 12 + 6}s`,
      delay: `${Math.random() * 8}s`,
    }))
  ).current;

  return (
    <div className="particles-container">
      {particles.map((p) => (
        <div
          key={p.id}
          className="particle"
          style={{
            left: p.left,
            width: p.width,
            height: p.height,
            animationDuration: p.duration,
            animationDelay: p.delay,
          }}
        />
      ))}
    </div>
  );
}

// A single team card for admin view that ticks its own timer
function TeamCard({ team, onReset, onRemove, onEdit }) {
  const elapsed = useLiveTime(team);
  return (
    <motion.div
      layout
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      transition={{ duration: 0.3 }}
      className="team-card"
    >
      <div className="team-card-header">
        <span className="team-card-name">{team.name}</span>
        <span className={`status-badge ${team.status === 'running' ? 'running' : 'stopped'}`}>
          {team.status}
        </span>
      </div>
      <div className="team-timer">{formatTime(elapsed)}</div>
      <div className="team-card-actions">
        <button className="btn-icon" onClick={() => onReset(team.id)} title="Reset Timer">
          <RotateCcw size={16} />
        </button>
        <button className="btn-icon" onClick={() => onEdit(team)} title="Edit Time">
          <Edit size={16} />
        </button>
        <button className="btn-icon btn-danger" onClick={() => onRemove(team.id)} title="Remove Player">
          <Trash2 size={16} />
        </button>
      </div>
    </motion.div>
  );
}

// Edit time modal
function EditTimeModal({ team, onClose, onSave }) {
  const currentElapsed = team.status === 'running'
    ? Date.now() - team.startTime
    : (team.elapsedTime || 0);

  const initH = Math.floor(currentElapsed / 3600000);
  const initM = Math.floor((currentElapsed % 3600000) / 60000);
  const initS = Math.floor((currentElapsed % 60000) / 1000);

  const [hours, setHours] = useState(initH);
  const [minutes, setMinutes] = useState(initM);
  const [seconds, setSeconds] = useState(initS);

  const handleSave = () => {
    const newMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
    onSave(team.id, newMs);
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <motion.div
        className="modal-box"
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="modal-title">Edit Time — {team.name}</h3>
        <div className="time-inputs">
          <div className="time-input-group">
            <label>Hours</label>
            <input type="number" min="0" max="99" value={hours} onChange={e => setHours(+e.target.value)} />
          </div>
          <div className="time-input-group">
            <label>Minutes</label>
            <input type="number" min="0" max="59" value={minutes} onChange={e => setMinutes(+e.target.value)} />
          </div>
          <div className="time-input-group">
            <label>Seconds</label>
            <input type="number" min="0" max="59" value={seconds} onChange={e => setSeconds(+e.target.value)} />
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-confirm" onClick={handleSave}>Set Time</button>
        </div>
      </motion.div>
    </div>
  );
}

function App() {
  const [teamName, setTeamName] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [joined, setJoined] = useState(false);
  const [teams, setTeams] = useState([]);
  const [myTeam, setMyTeam] = useState(null);
  const [editTarget, setEditTarget] = useState(null);

  // Ref so socket listeners always see the latest teamName without re-registering
  const teamNameRef = useRef('');
  useEffect(() => { teamNameRef.current = teamName; }, [teamName]);

  const myElapsed = useLiveTime(myTeam);

  useEffect(() => {
    socket.on('initial_data', (data) => setTeams(data));

    socket.on('timer_started', (team) => {
      setTeams(prev => {
        const filtered = prev.filter(t => t.id !== team.id);
        return [...filtered, team];
      });
      // Use ref to always get current teamName even though listener was registered once
      if (team.name === teamNameRef.current) {
        setMyTeam(team);
      }
    });

    socket.on('timer_reset', ({ teamId }) => {
      setTeams(prev => prev.map(t =>
        t.id === teamId ? { ...t, status: 'stopped', startTime: null, elapsedTime: 0 } : t
      ));
      setMyTeam(prev =>
        prev && prev.id === teamId
          ? { ...prev, status: 'stopped', startTime: null, elapsedTime: 0 }
          : prev
      );
    });

    socket.on('time_changed', (team) => {
      setTeams(prev => prev.map(t => t.id === team.id ? team : t));
      setMyTeam(prev => prev && prev.id === team.id ? team : prev);
    });

    socket.on('player_removed', ({ teamId }) => {
      setTeams(prev => prev.filter(t => t.id !== teamId));
      setMyTeam(prev => {
        if (prev && prev.id === teamId) {
          setJoined(false);
          return null;
        }
        return prev;
      });
    });

    return () => {
      socket.off('initial_data');
      socket.off('timer_started');
      socket.off('timer_reset');
      socket.off('time_changed');
      socket.off('player_removed');
    };
  }, []);

  const handleJoin = (e) => {
    e.preventDefault();
    if (!teamName.trim()) return;
    if (teamName.trim().toLowerCase() === 'admin') {
      setIsAdmin(true);
      socket.emit('join_admin');
    } else {
      setJoined(true);
    }
  };

  const startTimer = () => {
    socket.emit('start_timer', { teamName: teamName.trim() });
  };

  const resetTimer = (teamId) => socket.emit('reset_timer', { teamId });
  const removePlayer = (teamId) => socket.emit('remove_player', { teamId });
  const changeTime = (teamId, newMs) => socket.emit('change_time', { teamId, newTime: newMs });

  return (
    <div className="app-container">
      <div className="vine-lines" />
      <Particles />

      <header className="app-header">
        <h1 className="app-title">MindFlayer.io</h1>
        <p className="app-subtitle">Escape the Upside Down</p>
      </header>

      <AnimatePresence mode="wait">
        {!joined && !isAdmin ? (
          <motion.div
            key="join"
            className="glass-panel join-panel"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.4 }}
          >
            <form onSubmit={handleJoin}>
              <label className="form-label">Team Name</label>
              <input
                type="text"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                className="form-input"
                placeholder="Enter your team name..."
                required
              />
              <button type="submit" className="btn-primary">
                <Play size={16} fill="currentColor" />
                Enter the Dimension
              </button>
            </form>
          </motion.div>
        ) : isAdmin ? (
          <motion.div
            key="admin"
            className="admin-container"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5 }}
          >
            <div className="admin-header">
              <h2 className="admin-title">
                <Shield size={28} />
                Admin Control
              </h2>
              <span className="admin-count">Active Teams: {teams.filter(t => t.status === 'running').length} / {teams.length}</span>
            </div>

            {teams.length === 0 ? (
              <div className="empty-state glass-panel">
                <p>NO TEAMS IN THE UPSIDE DOWN YET...</p>
              </div>
            ) : (
              <div className="teams-grid">
                <AnimatePresence>
                  {teams.map((team) => (
                    <TeamCard
                      key={team.id}
                      team={team}
                      onReset={resetTimer}
                      onRemove={removePlayer}
                      onEdit={setEditTarget}
                    />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="player"
            className="glass-panel player-panel"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4 }}
          >
            <p className="player-team-name">{teamName}</p>
            <div className="timer-display">{formatTime(myElapsed)}</div>
            {!myTeam || myTeam.status === 'stopped' ? (
              <button onClick={startTimer} className="btn-primary">
                <Play size={18} fill="currentColor" />
                Start Survival Timer
              </button>
            ) : (
              <p className="status-running">⚡ Surviving...</p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {editTarget && (
        <EditTimeModal
          team={editTarget}
          onClose={() => setEditTarget(null)}
          onSave={changeTime}
        />
      )}
    </div>
  );
}

export default App;
