import { useState, useEffect, useCallback, useRef } from "react";

type CellType = "empty" | "trace" | "blocked" | "padA" | "padB" | "locked";
type GameStatus = "playing" | "won" | "lost" | "idle";
type GameScreen = "menu" | "settings" | "leaderboard" | "game";

type LeaderboardEntry = {
  username: string;
  score: number;
};

type SavedGame = {
  username: string;
  grid: CellType[][];
  padA: [number, number];
  padB: [number, number];
  timeLeft: number;
  gameState: GameStatus;
  level: number;
  score: number;
  highScore: number;
  streak: number;
  bestStreak: number;
  wrongTraces: number;
};

type PCBFixerProps = {
  onClose: () => void;
  onMinimize: () => void;
  onMaximize: () => void;
  isActive: boolean;
  setActive: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
};

const GRID_COLS = 10;
const GRID_ROWS = 8;
const SAVE_KEY = "pcbfixer-save-v1";
const API_BASE_URL = import.meta.env.VITE_API_URL || "";

function isCellGrid(value: unknown): value is CellType[][] {
  const validCells: CellType[] = ["empty", "trace", "blocked", "padA", "padB", "locked"];
  return (
    Array.isArray(value) &&
    value.length === GRID_ROWS &&
    value.every(
      (row) =>
        Array.isArray(row) &&
        row.length === GRID_COLS &&
        row.every((cell) => validCells.includes(cell)),
    )
  );
}

function isGridPosition(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    Number.isInteger(value[0]) &&
    Number.isInteger(value[1]) &&
    value[0] >= 0 &&
    value[0] < GRID_COLS &&
    value[1] >= 0 &&
    value[1] < GRID_ROWS
  );
}

function loadSavedGame(): Partial<SavedGame> {
  const raw = localStorage.getItem(SAVE_KEY);
  if (!raw) return {};

  try {
    const saved = JSON.parse(raw) as Partial<SavedGame>;
    const validStatus = ["playing", "won", "lost", "idle"].includes(
      saved.gameState || "",
    );
    return {
      username: typeof saved.username === "string" ? saved.username : "",
      grid: isCellGrid(saved.grid) ? saved.grid : [],
      padA: isGridPosition(saved.padA) ? saved.padA : [0, 0],
      padB: isGridPosition(saved.padB) ? saved.padB : [9, 7],
      timeLeft:
        typeof saved.timeLeft === "number" && Number.isFinite(saved.timeLeft)
          ? Math.max(0, saved.timeLeft)
          : 25,
      gameState: validStatus ? saved.gameState : "idle",
      level:
        typeof saved.level === "number" && Number.isFinite(saved.level)
          ? Math.max(1, Math.floor(saved.level))
          : 1,
      score:
        typeof saved.score === "number" && Number.isFinite(saved.score)
          ? Math.max(0, saved.score)
          : 0,
      highScore:
        typeof saved.highScore === "number" && Number.isFinite(saved.highScore)
          ? Math.max(0, saved.highScore)
          : 0,
      streak:
        typeof saved.streak === "number" && Number.isFinite(saved.streak)
          ? Math.max(0, saved.streak)
          : 0,
      bestStreak:
        typeof saved.bestStreak === "number" && Number.isFinite(saved.bestStreak)
          ? Math.max(0, saved.bestStreak)
          : 0,
      wrongTraces:
        typeof saved.wrongTraces === "number" &&
        Number.isFinite(saved.wrongTraces)
          ? Math.max(0, saved.wrongTraces)
          : 0,
    };
  } catch (error) {
    console.error("Failed to restore PCB-Fixer progress:", error);
    return {};
  }
}

interface LevelConfig {
  level: number;
  time: number;
  blockedRatio: number;
  lockedCells: number;
  label: string;
  pathRandomness: number;
  minPathLength: number;
}

const LEVELS: LevelConfig[] = [
  { level: 1, time: 25, blockedRatio: 0.1, lockedCells: 0, label: "NOVICE", pathRandomness: 0.05, minPathLength: 8 },
  { level: 2, time: 22, blockedRatio: 0.15, lockedCells: 0, label: "APPRENTICE", pathRandomness: 0.15, minPathLength: 10 },
  { level: 3, time: 20, blockedRatio: 0.2, lockedCells: 1, label: "TECHNICIAN", pathRandomness: 0.25, minPathLength: 12 },
  { level: 4, time: 18, blockedRatio: 0.25, lockedCells: 1, label: "ENGINEER", pathRandomness: 0.35, minPathLength: 14 },
  { level: 5, time: 16, blockedRatio: 0.3, lockedCells: 2, label: "SPECIALIST", pathRandomness: 0.45, minPathLength: 16 },
  { level: 6, time: 14, blockedRatio: 0.35, lockedCells: 2, label: "EXPERT", pathRandomness: 0.55, minPathLength: 20 },
  { level: 7, time: 12, blockedRatio: 0.4, lockedCells: 3, label: "MASTER", pathRandomness: 0.65, minPathLength: 24 },
  { level: 8, time: 10, blockedRatio: 0.45, lockedCells: 3, label: "GURU", pathRandomness: 0.75, minPathLength: 28 },
  { level: 9, time: 9, blockedRatio: 0.5, lockedCells: 4, label: "LEGEND", pathRandomness: 0.85, minPathLength: 32 },
  { level: 10, time: 8, blockedRatio: 0.55, lockedCells: 4, label: "NIGHTMARE", pathRandomness: 0.9, minPathLength: 36 },
  { level: 11, time: 7, blockedRatio: 0.6, lockedCells: 5, label: "HELL", pathRandomness: 0.95, minPathLength: 40 },
  { level: 12, time: 6, blockedRatio: 0.65, lockedCells: 5, label: "IMPOSSIBLE", pathRandomness: 1.0, minPathLength: 44 },
];

function getLevelConfig(level: number): LevelConfig {
  if (level <= LEVELS.length) return LEVELS[level - 1];
  const extra = level - 12;
  return {
    level,
    time: Math.max(4, 6 - extra),
    blockedRatio: Math.min(0.75, 0.65 + extra * 0.03),
    lockedCells: Math.min(8, 5 + extra),
    label: `LEVEL ${level}`,
    pathRandomness: 1.0,
    minPathLength: 44 + extra * 4,
  };
}

function generateSolvablePuzzle(config: LevelConfig): {
  grid: CellType[][];
  padA: [number, number];
  padB: [number, number];
  solutionPath: [number, number][];
} {
  const grid: CellType[][] = Array.from({ length: GRID_ROWS }, () =>
    Array.from({ length: GRID_COLS }, () => "empty"),
  );

  const padA: [number, number] = [
    Math.floor(Math.random() * 3),
    Math.floor(Math.random() * 2),
  ];
  const padB: [number, number] = [
    GRID_COLS - 1 - Math.floor(Math.random() * 3),
    GRID_ROWS - 1 - Math.floor(Math.random() * 2),
  ];

  grid[padA[1]][padA[0]] = "padA";
  grid[padB[1]][padB[0]] = "padB";

  const solutionPath = generateWindingPath(padA, padB, config);

  const protectedCells = new Set<string>();
  solutionPath.forEach(([x, y]) => protectedCells.add(`${x},${y}`));
  protectedCells.add(`${padA[0]},${padA[1]}`);
  protectedCells.add(`${padB[0]},${padB[1]}`);

  const totalCells = GRID_COLS * GRID_ROWS;
  const blockedCount = Math.floor(totalCells * config.blockedRatio);
  let placed = 0;
  let attempts = 0;

  while (placed < blockedCount && attempts < 1000) {
    const x = Math.floor(Math.random() * GRID_COLS);
    const y = Math.floor(Math.random() * GRID_ROWS);
    const key = `${x},${y}`;
    if (!protectedCells.has(key) && grid[y][x] === "empty") {
      grid[y][x] = "blocked";
      placed++;
    }
    attempts++;
  }

  if (config.lockedCells > 0) {
    let lockedPlaced = 0;
    let lockedAttempts = 0;
    while (lockedPlaced < config.lockedCells && lockedAttempts < 500) {
      const x = Math.floor(Math.random() * GRID_COLS);
      const y = Math.floor(Math.random() * GRID_ROWS);
      const key = `${x},${y}`;
      if (!protectedCells.has(key) && grid[y][x] === "empty") {
        grid[y][x] = "locked";
        lockedPlaced++;
      }
      lockedAttempts++;
    }
  }

  return { grid, padA, padB, solutionPath };
}

function generateWindingPath(
  start: [number, number],
  end: [number, number],
  config: LevelConfig,
): [number, number][] {
  const path: [number, number][] = [start];
  const visited = new Set<string>([`${start[0]},${start[1]}`]);
  let current = start;

  while (current[0] !== end[0] || current[1] !== end[1]) {
    const neighbors = getNeighbors(current, visited);
    if (neighbors.length === 0) {
      if (path.length > 2) {
        path.pop();
        current = path[path.length - 1];
        continue;
      }
      break;
    }

    const scored = neighbors.map(([nx, ny]) => {
      const distToGoal = Math.abs(nx - end[0]) + Math.abs(ny - end[1]);
      const randomFactor = Math.random() * config.pathRandomness * 20;
      return {
        pos: [nx, ny] as [number, number],
        score: distToGoal + randomFactor,
      };
    });

    scored.sort((a, b) => a.score - b.score);
    const pickIndex = Math.floor(
      Math.random() *
        Math.min(scored.length, 1 + Math.floor(config.pathRandomness * 3)),
    );
    const next = scored[Math.min(pickIndex, scored.length - 1)].pos;

    path.push(next);
    visited.add(`${next[0]},${next[1]}`);
    current = next;

    if (path.length > GRID_COLS * GRID_ROWS) break;
  }

  return path;
}

function getNeighbors(
  pos: [number, number],
  visited: Set<string>,
): [number, number][] {
  const directions = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ];
  const result: [number, number][] = [];
  for (const [dx, dy] of directions) {
    const nx = pos[0] + dx;
    const ny = pos[1] + dy;
    if (
      nx >= 0 &&
      nx < GRID_COLS &&
      ny >= 0 &&
      ny < GRID_ROWS &&
      !visited.has(`${nx},${ny}`)
    ) {
      result.push([nx, ny]);
    }
  }
  return result;
}

function isConnected(
  grid: CellType[][],
  start: [number, number],
  end: [number, number],
): boolean {
  const queue: [number, number][] = [start];
  const visited = new Set<string>([`${start[0]},${start[1]}`]);
  const directions = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
  ];

  while (queue.length > 0) {
    const [cx, cy] = queue.shift()!;
    if (cx === end[0] && cy === end[1]) return true;
    for (const [dx, dy] of directions) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx >= 0 && nx < GRID_COLS && ny >= 0 && ny < GRID_ROWS) {
        const key = `${nx},${ny}`;
        const cell = grid[ny][nx];
        if (!visited.has(key) && (cell === "trace" || cell === "padB")) {
          visited.add(key);
          queue.push([nx, ny]);
        }
      }
    }
  }
  return false;
}

export function PCBFixer({
  onClose,
  onMinimize,
  onMaximize,
  isActive,
  setActive,
  darkMode,
  onToggleDarkMode,
}: PCBFixerProps) {
  const [savedGame] = useState(loadSavedGame);
  const [playerName, setPlayerName] = useState(savedGame.username || "");
  const [nameError, setNameError] = useState("");
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardError, setLeaderboardError] = useState("");
  const [gameScreen, setGameScreen] = useState<GameScreen>("menu");
  const [grid, setGrid] = useState<CellType[][]>(savedGame.grid || []);
  const [padA, setPadA] = useState<[number, number]>(savedGame.padA || [0, 0]);
  const [padB, setPadB] = useState<[number, number]>(savedGame.padB || [9, 7]);
  const [timeLeft, setTimeLeft] = useState(savedGame.timeLeft ?? 25);
  const [gameState, setGameState] = useState<GameStatus>(
    savedGame.gameState || "idle",
  );
  const [powerOn, setPowerOn] = useState(false);
  const [flickerPhase, setFlickerPhase] = useState(false);
  const [level, setLevel] = useState(savedGame.level || 1);
  const [score, setScore] = useState(savedGame.score || 0);
  const [highScore, setHighScore] = useState(
    savedGame.highScore ??
      Number.parseInt(localStorage.getItem("pcbfixer-highscore") || "0", 10),
  );
  const [streak, setStreak] = useState(savedGame.streak || 0);
  const [bestStreak, setBestStreak] = useState(
    savedGame.bestStreak ??
      Number.parseInt(localStorage.getItem("pcbfixer-beststreak") || "0", 10),
  );
  const [showLevelUp, setShowLevelUp] = useState(false);
  const [dragPath, setDragPath] = useState<[number, number][]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [shakeGrid, setShakeGrid] = useState(false);
  const [wrongTraces, setWrongTraces] = useState(savedGame.wrongTraces || 0);
  const [hintText, setHintText] = useState("");
  const [touchFeedback, setTouchFeedback] = useState<{ x: number; y: number; show: boolean }>({ x: 0, y: 0, show: false });

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const flickerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const gameAreaRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const dragPathRef = useRef<[number, number][]>([]);
  const gridStateRef = useRef<CellType[][]>([]);
  const padARef = useRef<[number, number]>([0, 0]);
  const padBRef = useRef<[number, number]>([9, 7]);

  const config = getLevelConfig(level);

  const loadLeaderboard = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/game/leaderboard`);
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          result && typeof result.error === "string"
            ? result.error
            : `Leaderboard request failed (HTTP ${response.status}).`;
        throw new Error(message);
      }
      if (!result?.success || !Array.isArray(result.data)) {
        throw new Error(result?.error || "Invalid leaderboard response.");
      }

      setLeaderboard(
        result.data.filter(
          (entry: unknown): entry is LeaderboardEntry =>
            !!entry &&
            typeof entry === "object" &&
            "username" in entry &&
            typeof entry.username === "string" &&
            "score" in entry &&
            typeof entry.score === "number",
        ),
      );
      setLeaderboardError("");
    } catch (error) {
      console.error("Failed to refresh global leaderboard:", error);
      setLeaderboardError(
        error instanceof Error ? error.message : "Global leaderboard unavailable.",
      );
    }
  }, []);

  const submitLeaderboardScore = useCallback(
    async (username: string, newScore: number) => {
      const response = await fetch(`${API_BASE_URL}/api/game/leaderboard`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, score: newScore }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Could not save leaderboard score.");
      }
      await loadLeaderboard();
    },
    [loadLeaderboard],
  );

  useEffect(() => {
    void loadLeaderboard();
    const interval = window.setInterval(() => {
      void loadLeaderboard();
    }, 10000);
    return () => window.clearInterval(interval);
  }, [loadLeaderboard]);

  useEffect(() => {
    const saved: SavedGame = {
      username: playerName,
      grid,
      padA,
      padB,
      timeLeft,
      gameState,
      level,
      score,
      highScore,
      streak,
      bestStreak,
      wrongTraces,
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
  }, [
    playerName,
    grid,
    padA,
    padB,
    timeLeft,
    gameState,
    level,
    score,
    highScore,
    streak,
    bestStreak,
    wrongTraces,
  ]);

  useEffect(() => { isDraggingRef.current = isDragging; }, [isDragging]);
  useEffect(() => { dragPathRef.current = dragPath; }, [dragPath]);
  useEffect(() => { gridStateRef.current = grid; }, [grid]);
  useEffect(() => { padARef.current = padA; }, [padA]);
  useEffect(() => { padBRef.current = padB; }, [padB]);

  const initBoard = useCallback(
    (startLevel?: number) => {
      const lvl = startLevel ?? level;
      const cfg = getLevelConfig(lvl);
      const { grid: newGrid, padA: a, padB: b } = generateSolvablePuzzle(cfg);

      setGrid(newGrid);
      setPadA(a);
      setPadB(b);
      setTimeLeft(cfg.time);
      setGameState("playing");
      setPowerOn(false);
      setFlickerPhase(false);
      setShowLevelUp(false);
      setDragPath([]);
      setIsDragging(false);
      isDraggingRef.current = false;
      dragPathRef.current = [];
      setWrongTraces(0);
      setShakeGrid(false);
      setHintText("Touch & drag from PAD A to PAD B!");
    },
    [level],
  );

  const startGame = () => {
    if (!playerName.trim()) {
      setNameError("Enter a username before playing.");
      setGameScreen("settings");
      return;
    }
    setPlayerName(playerName.trim());
    setNameError("");
    if (gameState !== "playing" || grid.length === 0 || timeLeft <= 0) {
      initBoard();
    }
    setGameScreen("game");
  };

  useEffect(() => {
    if (gameScreen === "game" && gameState === "playing" && timeLeft > 0) {
      timerRef.current = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            setGameState("lost");
            setStreak(0);
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [gameScreen, gameState, timeLeft]);

  useEffect(() => {
    if (flickerPhase) {
      let count = 0;
      flickerRef.current = setInterval(() => {
        setPowerOn((prev) => !prev);
        count++;
        if (count > 15) {
          if (flickerRef.current) clearInterval(flickerRef.current);
          setPowerOn(true);
          setFlickerPhase(false);
        }
      }, 80);
    }
    return () => { if (flickerRef.current) clearInterval(flickerRef.current); };
  }, [flickerPhase]);

  useEffect(() => {
    if (gameScreen === "game" && gameState === "playing" && grid.length > 0) {
      if (isConnected(grid, padA, padB)) {
        setGameState("won");
        if (timerRef.current) clearInterval(timerRef.current);

        const timeBonus = timeLeft * 10;
        const levelBonus = level * 50;
        const newScore = Math.max(
          0,
          score + 100 + timeBonus + levelBonus - wrongTraces * 5,
        );
        setScore(newScore);

        const newStreak = streak + 1;
        setStreak(newStreak);

        if (newScore > highScore) {
          setHighScore(newScore);
          localStorage.setItem("pcbfixer-highscore", newScore.toString());
        }
        if (playerName.trim()) {
          void submitLeaderboardScore(playerName.trim(), newScore).catch(
            (error: unknown) => {
              console.error("Could not publish score:", error);
              setLeaderboardError("Your score could not be saved globally.");
            },
          );
        }
        if (newStreak > bestStreak) {
          setBestStreak(newStreak);
          localStorage.setItem("pcbfixer-beststreak", newStreak.toString());
        }

        setFlickerPhase(true);
      }
    }
  }, [
    grid,
    gameState,
    padA,
    padB,
    score,
    streak,
    highScore,
    bestStreak,
    level,
    timeLeft,
    wrongTraces,
    playerName,
    submitLeaderboardScore,
    gameScreen,
  ]);

  // 🔥 PERBAIKAN UTAMA: Menggunakan document.elementFromPoint untuk akurasi posisi pixel-perfect
  const getCellFromPoint = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const element = document.elementFromPoint(clientX, clientY);
      if (!element) return null;
      
      const cellElement = element.closest("[data-pcb-cell]");
      if (!cellElement) return null;

      const x = parseInt(cellElement.getAttribute("data-x") || "-1", 10);
      const y = parseInt(cellElement.getAttribute("data-y") || "-1", 10);

      if (x >= 0 && x < GRID_COLS && y >= 0 && y < GRID_ROWS) {
        return [x, y];
      }
      return null;
    },
    [],
  );

  const processDragStart = useCallback(
    (clientX: number, clientY: number) => {
      if (gameStateRef.current !== "playing") return;

      const cell = getCellFromPoint(clientX, clientY);
      if (!cell) return;

      const [x, y] = cell;
      const cellType = gridStateRef.current[y]?.[x];

      if (cellType !== "padA") {
        setShakeGrid(true);
        setTimeout(() => setShakeGrid(false), 300);
        setHintText("Start from PAD A!");
        return;
      }

      setIsDragging(true);
      isDraggingRef.current = true;
      setDragPath([[x, y]]);
      dragPathRef.current = [[x, y]];
      setHintText("Drag to Pad B...");
      setTouchFeedback({ x: clientX, y: clientY, show: true });
    },
    [getCellFromPoint],
  );

  const processDragMove = useCallback(
    (clientX: number, clientY: number) => {
      if (!isDraggingRef.current || gameStateRef.current !== "playing") return;

      const cell = getCellFromPoint(clientX, clientY);
      if (!cell) return;

      const [x, y] = cell;
      const lastPos = dragPathRef.current[dragPathRef.current.length - 1];
      if (!lastPos) return;

      if (lastPos[0] === x && lastPos[1] === y) return;

      const dx = Math.abs(x - lastPos[0]);
      const dy = Math.abs(y - lastPos[1]);
      if (dx + dy !== 1) return;

      const alreadyInPath = dragPathRef.current.some(([px, py]) => px === x && py === y);
      if (alreadyInPath) return;

      const cellType = gridStateRef.current[y]?.[x];
      if (cellType === "blocked" || cellType === "locked") {
        setShakeGrid(true);
        setTimeout(() => setShakeGrid(false), 300);
        return;
      }

      const newPath = [...dragPathRef.current, [x, y] as [number, number]];
      dragPathRef.current = newPath;
      setDragPath(newPath);

      setGrid((prev) => {
        const next = prev.map((row) => [...row]);
        for (let ry = 0; ry < GRID_ROWS; ry++) {
          for (let rx = 0; rx < GRID_COLS; rx++) {
            if (next[ry][rx] === "trace") next[ry][rx] = "empty";
          }
        }
        newPath.forEach(([px, py]) => {
          if (next[py][px] === "empty") next[py][px] = "trace";
        });
        return next;
      });

      if (cellType === "padB") {
        setHintText("Release to confirm!");
      }

      setTouchFeedback({ x: clientX, y: clientY, show: true });
    },
    [getCellFromPoint],
  );

  const processDragEnd = useCallback(() => {
    if (!isDraggingRef.current) return;

    const lastPos = dragPathRef.current[dragPathRef.current.length - 1];
    const reachedB = lastPos && lastPos[0] === padBRef.current[0] && lastPos[1] === padBRef.current[1];

    if (!reachedB) {
      setGrid((prev) => {
        const next = prev.map((row) => [...row]);
        for (let y = 0; y < GRID_ROWS; y++) {
          for (let x = 0; x < GRID_COLS; x++) {
            if (next[y][x] === "trace") next[y][x] = "empty";
          }
        }
        return next;
      });
      setWrongTraces((w) => w + 1);
      setHintText("RELEASED! Path reset. Try again from Pad A.");
      setShakeGrid(true);
      setTimeout(() => setShakeGrid(false), 300);
    } else {
      setHintText("Connection made! Checking...");
    }

    setIsDragging(false);
    isDraggingRef.current = false;
    dragPathRef.current = [];
    setDragPath([]);
    setTouchFeedback((prev) => ({ ...prev, show: false }));
  }, []);

  const pauseGame = () => {
    if (isDraggingRef.current) {
      setGrid((prev) =>
        prev.map((row) => row.map((cell) => (cell === "trace" ? "empty" : cell))),
      );
      setIsDragging(false);
      isDraggingRef.current = false;
      dragPathRef.current = [];
      setDragPath([]);
      setTouchFeedback((prev) => ({ ...prev, show: false }));
    }
    setGameScreen("menu");
  };

  const gameStateRef = useRef(gameState);
  useEffect(() => { gameStateRef.current = gameState; }, [gameState]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      processDragStart(e.clientX, e.clientY);
    },
    [processDragStart],
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      processDragMove(e.clientX, e.clientY);
    },
    [processDragMove],
  );

  const handleMouseUp = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      processDragEnd();
    },
    [processDragEnd],
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      const target = e.target as HTMLElement;
      if (target.closest(".pcb-grid-container") !== null) {
        e.preventDefault();
        processDragStart(touch.clientX, touch.clientY);
      }
    },
    [processDragStart],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (!isDraggingRef.current || e.touches.length !== 1) return;
      e.preventDefault();
      const touch = e.touches[0];
      processDragMove(touch.clientX, touch.clientY);
    },
    [processDragMove],
  );

  const handleTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      if (!isDraggingRef.current) return;
      e.preventDefault();
      processDragEnd();
    },
    [processDragEnd],
  );

  useEffect(() => {
    if (!isDragging) return;

    const onMouseMove = (e: MouseEvent) => {
      e.preventDefault();
      processDragMove(e.clientX, e.clientY);
    };
    const onMouseUp = () => processDragEnd();
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      e.preventDefault();
      processDragMove(e.touches[0].clientX, e.touches[0].clientY);
    };
    const onTouchEnd = () => processDragEnd();

    window.addEventListener("mousemove", onMouseMove, { passive: false });
    window.addEventListener("mouseup", onMouseUp);
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd);
    window.addEventListener("touchcancel", onTouchEnd);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [isDragging, processDragMove, processDragEnd]);

  const handleNextLevel = () => {
    const nextLevel = level + 1;
    setLevel(nextLevel);
    setShowLevelUp(true);
    setTimeout(() => { initBoard(nextLevel); }, 1500);
  };

  const handleRestart = () => {
    setLevel(1);
    setScore(0);
    setStreak(0);
    initBoard(1);
  };

  const getCellStyle = (cell: CellType, x: number, y: number): React.CSSProperties => {
    const isInDragPath = dragPath.some(([px, py]) => px === x && py === y);
    const isLastDrag = dragPath.length > 0 && dragPath[dragPath.length - 1][0] === x && dragPath[dragPath.length - 1][1] === y;

    const base: React.CSSProperties = {
      width: "100%",
      height: "100%",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: "10px",
      fontWeight: "bold",
      userSelect: "none",
      WebkitUserSelect: "none",
      transition: "all 0.15s ease",
      position: "relative",
      overflow: "hidden",
      border: "1px solid #003300",
    };

    if (powerOn) { base.backgroundColor = "#32CD32"; } 
    else if (flickerPhase) { base.backgroundColor = Math.random() > 0.5 ? "#32CD32" : "#002200"; } 
    else { base.backgroundColor = "#002200"; }

    if (cell === "empty" || cell === "trace") {
      base.backgroundImage = `
        linear-gradient(90deg, transparent 48%, ${powerOn ? "#228B22" : "#004400"} 49%, ${powerOn ? "#228B22" : "#004400"} 51%, transparent 52%),
        linear-gradient(0deg, transparent 48%, ${powerOn ? "#228B22" : "#004400"} 49%, ${powerOn ? "#228B22" : "#004400"} 51%, transparent 52%)
      `;
    }

    if (cell === "trace" || isInDragPath) {
      if (powerOn) {
        base.backgroundColor = "#E0FFE0";
        base.boxShadow = "inset 0 0 15px #fff, 0 0 15px #fff, 0 0 25px #00ffff";
        base.border = "1px solid #fff";
        base.zIndex = 2;
      } else {
        base.backgroundColor = isInDragPath ? "#FFD700" : "#DAA520";
        base.boxShadow = isInDragPath ? "0 0 10px #FFD700, inset 0 0 5px #FFA500" : "inset 0 0 4px #B8860B";
        base.border = isLastDrag ? "2px solid #FF00FF" : "1px solid #B8860B";
      }
    }

    if (cell === "blocked") {
      base.backgroundColor = powerOn ? "#1a1a1a" : "#0a0a0a";
      base.border = `1px solid ${powerOn ? "#444" : "#222"}`;
    }

    if (cell === "locked") {
      base.backgroundColor = "#330000";
      base.border = "2px dashed #FF0040";
      base.opacity = 0.8;
    }

    if (cell === "padA" || cell === "padB") {
      base.backgroundColor = powerOn ? "#00ff00" : "#228B22";
      base.boxShadow = powerOn ? "0 0 20px #00ff00, inset 0 0 10px #fff" : "none";
      base.border = "2px solid #fff";
    }

    return base;
  };

  const getCellContent = (cell: CellType, x: number, y: number) => {
    const isLastDrag = dragPath.length > 0 && dragPath[dragPath.length - 1][0] === x && dragPath[dragPath.length - 1][1] === y;

    if (cell === "padA") return <span className="text-white text-xs font-bold">A</span>;
    if (cell === "padB") return <span className="text-white text-xs font-bold">B</span>;
    if (cell === "locked") return <span className="text-[10px]">🔒</span>;
    if (cell === "blocked")
      return (
        <div className="w-[70%] h-[40%] bg-[#333] border border-[#444] rounded-sm relative pointer-events-none">
          <div className="absolute left-[15%] top-[-20%] w-[8%] h-[140%] bg-[#888]" />
          <div className="absolute right-[15%] top-[-20%] w-[8%] h-[140%] bg-[#888]" />
          <div className="absolute left-[20%] top-[30%] w-[60%] h-[2px] bg-[#666]" />
        </div>
      );
    if (cell === "trace" || isLastDrag) {
      if (powerOn) return <div className="w-[80%] h-[80%] bg-white/90 rounded-sm shadow-[0_0_8px_#fff,0_0_16px_#00ffff] pointer-events-none" />;
      return <div className="w-[80%] h-[80%] rounded-sm bg-[#DAA520] shadow-[inset_0_0_4px_#B8860B] pointer-events-none" style={isLastDrag ? {backgroundColor: "#FF00FF"} : {}} />;
    }
    return null;
  };

  return (
    <div className={`window h-full flex flex-col ${isActive ? "ring-2 ring-[#FF00FF]" : ""}`} onClick={setActive}>
      {/* Title Bar */}
      <div className="title-bar flex items-center justify-between cursor-move shrink-0">
        <div className="flex items-center gap-2">
          <span>🔧</span>
          <span className="hidden sm:inline">PCB-FIXER v3.0 — LVL {level} [{config.label}]</span>
          <span className="sm:hidden">PCB L{level}</span>
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={(e) => { e.stopPropagation(); onMinimize(); }} className="hidden sm:inline px-2 hover:bg-white/20">🗕</button>
          <button type="button" onClick={(e) => { e.stopPropagation(); onMaximize(); }} className="hidden sm:inline px-2 hover:bg-white/20">🗖</button>
          <button type="button" onClick={(e) => { e.stopPropagation(); onClose(); }} className="px-2 hover:bg-red-500 hover:text-white">✕</button>
        </div>
      </div>

      {gameScreen !== "game" ? (
        <div className="window-scroll flex-1 min-h-0 overflow-y-auto bg-[#001100] p-4 sm:p-6 text-white">
          <div className="mx-auto flex min-h-full w-full max-w-[420px] flex-col justify-center gap-4">
            {gameScreen === "menu" && (
              <section className="space-y-3 text-center" aria-label="PCB-Fixer menu">
                <h2 className="text-[#32CD32] text-xl leading-relaxed">PCB-FIXER</h2>
                <p className="text-[#FFD700] text-[10px]">
                  {playerName ? `PLAYER: ${playerName}` : "Atur Username pada pengaturan sebelum bermain"}
                </p>
                {gameState === "playing" && (
                  <p className="text-[#00ffff] text-[10px]">
                    GAME PAUSED · LEVEL {level} · SCORE {score}
                  </p>
                )}
                <button type="button" onClick={startGame} className="nes-btn is-primary w-full text-xs">
                  {gameState === "playing" ? "CONTINUE" : gameState === "idle" ? "PLAY" : "PLAY AGAIN"}
                </button>
                <button
                  type="button"
                  onClick={() => setGameScreen("settings")}
                  className="nes-btn w-full text-xs"
                >
                  SETTINGS
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setGameScreen("leaderboard");
                    void loadLeaderboard();
                  }}
                  className="nes-btn is-warning w-full text-xs"
                >
                  LEADERBOARD
                </button>
              </section>
            )}

            {gameScreen === "settings" && (
              <section className="space-y-4" aria-label="PCB-Fixer settings">
                <h2 className="text-center text-[#FFD700] text-sm">SETTINGS</h2>
                <div>
                  <label htmlFor="pcb-player-name" className="mb-2 block text-[10px] text-[#FFD700]">
                    USERNAME
                  </label>
                  <input
                    id="pcb-player-name"
                    type="text"
                    value={playerName}
                    maxLength={24}
                    onChange={(event) => {
                      setPlayerName(event.target.value);
                      setNameError("");
                    }}
                    disabled={gameState === "playing"}
                    placeholder="Masukkan Username"
                    className="w-full border border-[#FF00FF] bg-[#001100] px-3 py-2 text-xs text-white placeholder:text-gray-500 disabled:opacity-70"
                    aria-required="true"
                    aria-describedby={nameError ? "pcb-player-name-error" : undefined}
                  />
                  {nameError && (
                    <p id="pcb-player-name-error" role="alert" className="mt-2 text-[10px] text-[#FF6666]">
                      {nameError}
                    </p>
                  )}
                  {gameState === "playing" && (
                    <p className="mt-2 text-[9px] text-gray-400">
                      Finish or restart the current game before changing username.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  aria-pressed={darkMode}
                  className="nes-btn w-full text-xs"
                >
                  {darkMode ? "☀️ NIGHT MODE: ON" : "🌙 NIGHT MODE: OFF"}
                </button>
                <button type="button" onClick={startGame} className="nes-btn is-success w-full text-xs">
                  {gameState === "playing" ? "CONTINUE GAME" : "SAVE & PLAY"}
                </button>
                <button type="button" onClick={() => setGameScreen("menu")} className="nes-btn is-primary w-full text-xs">
                  BACK TO MENU
                </button>
              </section>
            )}

            {gameScreen === "leaderboard" && (
              <section className="space-y-3" aria-label="Global leaderboard">
                <h2 className="text-center text-[#FFD700] text-sm">GLOBAL LEADERBOARD</h2>
                {leaderboardError && (
                  <p role="status" className="text-center text-[10px] text-[#FF6666]">
                    {leaderboardError}
                  </p>
                )}
                {leaderboard.length > 0 ? (
                  <ol className="space-y-2 border border-[#32CD32]/40 bg-black/40 p-3 text-[10px]">
                    {leaderboard.map((entry, index) => (
                      <li key={entry.username} className="flex justify-between gap-3">
                        <span className="truncate">{index + 1}. {entry.username}</span>
                        <span className="shrink-0 text-[#00ffff]">{entry.score}</span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="py-4 text-center text-[10px] text-gray-400">
                    {leaderboardError ? "Leaderboard could not be loaded." : "No scores submitted yet."}
                  </p>
                )}
                <button type="button" onClick={() => void loadLeaderboard()} className="nes-btn w-full text-xs">
                  REFRESH
                </button>
                <button type="button" onClick={() => setGameScreen("menu")} className="nes-btn is-primary w-full text-xs">
                  BACK TO MENU
                </button>
              </section>
            )}
          </div>
        </div>
      ) : (
      /* Game Area */
      <div ref={gameAreaRef} className="window-scroll flex-1 min-h-0 p-2 sm:p-3 bg-[#001100] flex flex-col items-center justify-start overflow-y-auto">
        {/* Stats */}
        <div className="w-full max-w-[420px] flex items-center justify-between text-[10px] sm:text-xs mb-1 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[#FF00FF] font-bold">LVL {level}</span>
            <span className="text-[#FFD700]">{config.label}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[#00ffff] font-mono">🏆 {highScore}</span>
            <span className="text-[#32CD32] font-mono">🔥 {streak}</span>
            <span className="text-[#FF0040] font-mono">✗ {wrongTraces}</span>
          </div>
        </div>

        <div className="w-full max-w-[420px] flex items-center justify-between text-[10px] mb-1 shrink-0">
          <span className="text-[#FFD700]">SCORE: {score}</span>
          <span className={`${isDragging ? "text-[#FF00FF] animate-pulse" : "text-[#888]"}`}>{hintText}</span>
        </div>

        {/* Timer */}
        <div className="w-full max-w-[420px] mb-2 shrink-0">
          <div className="flex items-center justify-between mb-0.5">
            <span className={`text-[10px] font-bold ${timeLeft <= 5 ? "text-[#FF0040] animate-pulse" : "text-[#FF00FF]"}`}>⏱️ {timeLeft}s</span>
            {timeLeft <= 5 && gameState === "playing" && (
              <span className="text-[#FF0040] text-[10px] font-bold animate-pulse">⚠️ HURRY!</span>
            )}
          </div>
          <div className="w-full h-3 rounded border-2 overflow-hidden" style={{ borderColor: timeLeft <= 5 ? "#FF0040" : "#FF00FF", background: "#1a1a1a", boxShadow: timeLeft <= 5 ? "0 0 10px #FF0040" : "none" }}>
            <div className="h-full transition-all duration-1000 ease-linear" style={{ width: `${(timeLeft / config.time) * 100}%`, background: timeLeft <= 5 ? "linear-gradient(90deg, #FF0040, #FF6666)" : timeLeft <= config.time * 0.25 ? "linear-gradient(90deg, #FFD700, #FFAA00)" : "linear-gradient(90deg, #FF00FF, #C44BFF)", boxShadow: timeLeft <= 5 ? "0 0 15px #FF0040" : "none" }} />
          </div>
        </div>

        {/* Grid Container */}
        <div
          ref={gridRef}
          className={`pcb-grid-container grid gap-[1px] p-1 rounded-lg border-2 select-none ${shakeGrid ? "animate-shake" : ""}`}
          style={{
            gridTemplateColumns: `repeat(${GRID_COLS}, 1fr)`,
            gridTemplateRows: `repeat(${GRID_ROWS}, 1fr)`,
            width: "min(100%, 400px)",
            aspectRatio: `${GRID_COLS} / ${GRID_ROWS}`,
            background: powerOn ? "#32CD32" : flickerPhase ? "#1a5a1a" : "#001100",
            borderColor: powerOn ? "#32CD32" : timeLeft <= 5 && gameState === "playing" ? "#FF0040" : "#FF00FF30",
            boxShadow: powerOn ? "0 0 30px #32CD32, inset 0 0 15px #228B22" : timeLeft <= 5 && gameState === "playing" ? "0 0 15px #FF0040" : "none",
            touchAction: "none",
            WebkitTouchCallout: "none",
            WebkitUserSelect: "none",
            userSelect: "none",
            cursor: gameState === "playing" ? "crosshair" : "default",
            position: "relative",
          }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
        >
          {grid.map((row, y) =>
            row.map((cell, x) => (
              <div 
                key={`${x}-${y}`} 
                style={getCellStyle(cell, x, y)}
                data-pcb-cell="true"
                data-x={x}
                data-y={y}
              >
                {getCellContent(cell, x, y)}
              </div>
            )),
          )}
        </div>

        {/* Touch feedback indicator */}
        {touchFeedback.show && (
          <div
            className="fixed w-8 h-8 rounded-full border-2 border-[#FF00FF] bg-[#FF00FF]/30 pointer-events-none z-[300]"
            style={{ left: touchFeedback.x - 16, top: touchFeedback.y - 16, transform: "scale(1)" }}
          />
        )}

        {/* Controls */}
        <div className="mt-2 flex gap-2 flex-wrap justify-center shrink-0">
          <button
            type="button"
            onClick={pauseGame}
            className="nes-btn text-[10px] sm:text-xs px-3 py-1"
          >
            MENU / PAUSE
          </button>
          {gameState === "idle" || gameState === "won" || gameState === "lost" ? (
            <button
              onClick={gameState === "idle" ? startGame : () => initBoard()}
              className="nes-btn is-primary text-[10px] sm:text-xs px-3 py-1"
            >
              {gameState === "idle" ? "START GAME" : "PLAY AGAIN"}
            </button>
          ) : (
            <button onClick={() => initBoard()} className="nes-btn is-error text-[10px] sm:text-xs px-3 py-1">RESTART</button>
          )}
          {gameState === "won" && (
            <button onClick={handleNextLevel} className="nes-btn is-success text-[10px] sm:text-xs px-3 py-1 animate-bounce">NEXT LEVEL →</button>
          )}
        </div>

        {gameState === "idle" && (
          <div className="text-center mt-1 text-[#FFD700] text-[10px] max-w-[420px] shrink-0 leading-tight">
            <p>DRAG from Pad A → Pad B. Release = RESET!</p>
            <p className="text-[#FF0040]">⚠️ One mistake = start over. No mercy.</p>
          </div>
        )}
      </div>
      )}

      {/* Level Up Flash */}
      {gameScreen === "game" && showLevelUp && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[200]">
          <div className="text-center">
            <div className="text-4xl mb-2 animate-pulse">⚡</div>
            <h2 className="text-[#32CD32] text-xl font-bold tracking-widest animate-pulse">LEVEL {level} UNLOCKED</h2>
            <p className="text-[#FFD700] text-xs mt-1">{getLevelConfig(level).label}</p>
            <p className="text-[#FF0040] text-[10px] mt-1">{getLevelConfig(level).time}s | {Math.round(getLevelConfig(level).blockedRatio * 100)}% blocked</p>
          </div>
        </div>
      )}

      {/* Win Dialog */}
      {gameScreen === "game" && gameState === "won" && !flickerPhase && !showLevelUp && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[200] p-4">
          <div className="nes-container is-rounded is-dark !bg-[#002200] !border-[#32CD32] max-w-xs w-full text-center p-4">
            <div className="text-3xl mb-1">⚡</div>
            <h2 className="text-[#32CD32] text-base font-bold tracking-wider">CIRCUIT STABLE.</h2>
            <h2 className="text-[#00ffff] text-base font-bold mb-2 tracking-wider">SYSTEM ONLINE.</h2>
            <div className="text-[#FFD700] text-[10px] mb-1 space-y-0.5">
              <p>⏱️ Time Bonus: +{timeLeft * 10} pts</p>
              <p>📈 Level Bonus: +{level * 50} pts</p>
              <p className="text-[#FF00FF] font-bold text-xs">TOTAL: {score}</p>
            </div>
            <div className="flex gap-2 justify-center mt-3">
              <button onClick={handleNextLevel} className="nes-btn is-success text-[10px] px-3 py-1">NEXT →</button>
              <button onClick={handleRestart} className="nes-btn is-error text-[10px] px-3 py-1">RESET</button>
            </div>
          </div>
        </div>
      )}

      {/* Fail Dialog */}
      {gameScreen === "game" && gameState === "lost" && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-[200] p-4">
          <div className="nes-container is-rounded is-dark !bg-[#220000] !border-[#FF0040] max-w-xs w-full text-center p-4">
            <div className="text-3xl mb-1">💥</div>
            <h2 className="text-[#FF0040] text-base font-bold mb-2 tracking-wider">CIRCUIT FAILED.</h2>
            <p className="text-[#FFD700] text-[10px] mb-1">Time ran out before connection.</p>
            <p className="text-[#888] text-[10px] mb-1">Level {level} — {config.label}</p>
            <p className="text-[#FF00FF] text-[10px] mb-2">Score: {score} | Best: {bestStreak}</p>
            <div className="flex gap-2 justify-center">
              <button onClick={() => initBoard()} className="nes-btn is-primary text-[10px] px-3 py-1">RETRY</button>
              <button onClick={handleRestart} className="nes-btn is-error text-[10px] px-3 py-1">RESET ALL</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
