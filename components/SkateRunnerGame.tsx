"use client";

import { Pause, Play, RotateCcw, StepBack, StepForward, ChevronsUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type GameStatus = "ready" | "playing" | "paused" | "crashed";

type HudState = {
  score: number;
  best: number;
  speed: number;
  status: GameStatus;
};

type ControlAction = "start" | "pause" | "restart" | "left" | "right" | "jump";

const initialHud: HudState = {
  score: 0,
  best: 0,
  speed: 0,
  status: "ready"
};

function sendControl(action: ControlAction) {
  window.dispatchEvent(new CustomEvent("skate-runner:control", { detail: action }));
}

export default function SkateRunnerGame() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<any>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const [hud, setHud] = useState<HudState>(initialHud);

  useEffect(() => {
    const onHud = (event: Event) => {
      setHud((event as CustomEvent<HudState>).detail);
    };

    window.addEventListener("skate-runner:hud", onHud);
    return () => window.removeEventListener("skate-runner:hud", onHud);
  }, []);

  useEffect(() => {
    let disposed = false;

    async function bootGame() {
      const Phaser = await import("phaser");

      class SkateRunnerScene extends Phaser.Scene {
        private road!: any;
        private skyline!: any;
        private player!: any;
        private playerSprite!: any;
        private playerShadow!: any;
        private playerFx!: any;
        private obstacles: Array<{ lane: number; y: number; kind: string; sprite: any }> = [];
        private cursors!: any;
        private keys!: Record<string, any>;
        private status: GameStatus = "ready";
        private score = 0;
        private best = 0;
        private speed = 285;
        private spawnIn = 950;
        private playerLane = 1;
        private targetLane = 1;
        private playerBaseY = 640;
        private jumpTime = 0;
        private jumpDuration = 780;
        private jumpLift = 0;
        private dashOffset = 0;
        private lastHudTime = 0;
        private readonly width = 430;
        private readonly height = 760;
        private readonly horizonY = 124;
        private readonly bottomY = 780;
        private readonly laneWidth = 118;

        constructor() {
          super("SkateRunnerScene");
        }

        preload() {
          this.load.image("skateGirl", "/assets/skate-girl.png");
        }

        create() {
          this.best = Number(window.localStorage.getItem("skate-runner-best") || 0);
          this.cameras.main.setBackgroundColor("#101820");
          this.skyline = this.add.graphics();
          this.road = this.add.graphics();
          this.player = this.createPlayer();
          this.player.setPosition(this.laneX(this.playerLane, this.playerBaseY), this.playerBaseY);

          this.cursors = this.input.keyboard?.createCursorKeys();
          this.keys = this.input.keyboard?.addKeys("A,D,W,SPACE,P,R") as Record<string, any>;

          window.addEventListener("skate-runner:control", this.handleControl);
          this.drawWorld();
          this.emitHud(true);
        }

        update(time: number, delta: number) {
          this.handleKeyboard();

          if (this.status !== "playing") {
            this.animatePlayer(delta);
            return;
          }

          const dt = Math.min(delta, 34);
          this.score += dt * 0.018;
          this.speed = Math.min(620, 285 + this.score * 2.6);
          this.spawnIn -= dt;
          this.dashOffset += (this.speed * dt) / 1000;

          if (this.spawnIn <= 0) {
            this.spawnObstacle();
            this.spawnIn = Phaser.Math.Between(860, 1380) - Math.min(180, this.score * 0.45);
          }

          for (const obstacle of this.obstacles) {
            obstacle.y += (this.speed * dt) / 1000;
            this.placeObstacle(obstacle);
          }

          this.obstacles = this.obstacles.filter((obstacle) => {
            if (obstacle.y > this.height + 80) {
              obstacle.sprite.destroy();
              return false;
            }
            return true;
          });

          this.animatePlayer(dt);
          this.checkCollisions();
          this.drawWorld();
          this.emitHud(time - this.lastHudTime > 80);
        }

        destroy() {
          window.removeEventListener("skate-runner:control", this.handleControl);
        }

        private handleControl = (event: Event) => {
          const action = (event as CustomEvent<ControlAction>).detail;

          if (action === "start") {
            this.start();
          } else if (action === "pause") {
            this.togglePause();
          } else if (action === "restart") {
            this.restart();
          } else if (action === "left") {
            this.moveLane(-1);
          } else if (action === "right") {
            this.moveLane(1);
          } else if (action === "jump") {
            this.jump();
          }
        };

        private handleKeyboard() {
          if (Phaser.Input.Keyboard.JustDown(this.cursors.left) || Phaser.Input.Keyboard.JustDown(this.keys.A)) {
            this.moveLane(-1);
          }
          if (Phaser.Input.Keyboard.JustDown(this.cursors.right) || Phaser.Input.Keyboard.JustDown(this.keys.D)) {
            this.moveLane(1);
          }
          if (
            Phaser.Input.Keyboard.JustDown(this.cursors.up) ||
            Phaser.Input.Keyboard.JustDown(this.keys.W) ||
            Phaser.Input.Keyboard.JustDown(this.keys.SPACE)
          ) {
            this.jump();
          }
          if (Phaser.Input.Keyboard.JustDown(this.keys.P)) {
            this.togglePause();
          }
          if (Phaser.Input.Keyboard.JustDown(this.keys.R)) {
            this.restart();
          }
        }

        private start() {
          if (this.status === "ready") {
            this.status = "playing";
            this.emitHud(true);
          }
        }

        private togglePause() {
          if (this.status === "playing") {
            this.status = "paused";
          } else if (this.status === "paused") {
            this.status = "playing";
          }
          this.emitHud(true);
        }

        private restart() {
          for (const obstacle of this.obstacles) {
            obstacle.sprite.destroy();
          }
          this.obstacles = [];
          this.status = "playing";
          this.score = 0;
          this.speed = 285;
          this.spawnIn = 850;
          this.playerLane = 1;
          this.targetLane = 1;
          this.jumpTime = 0;
          this.jumpLift = 0;
          this.player.setPosition(this.laneX(1, this.playerBaseY), this.playerBaseY);
          this.player.setAngle(0);
          this.emitHud(true);
        }

        private crash() {
          this.status = "crashed";
          this.cameras.main.shake(180, 0.012);
          this.best = Math.max(this.best, Math.floor(this.score));
          window.localStorage.setItem("skate-runner-best", String(this.best));
          this.emitHud(true);
        }

        private moveLane(direction: -1 | 1) {
          if (this.status === "ready") {
            this.start();
          }
          if (this.status !== "playing") {
            return;
          }
          this.targetLane = Phaser.Math.Clamp(this.targetLane + direction, 0, 2);
        }

        private jump() {
          if (this.status === "ready") {
            this.start();
          }
          if (this.status !== "playing" || this.jumpTime > 0) {
            return;
          }
          this.jumpTime = 1;
        }

        private animatePlayer(delta: number) {
          let jumpProgress = 0;
          if (this.jumpTime > 0) {
            this.jumpTime += delta;
            jumpProgress = Phaser.Math.Clamp(this.jumpTime / this.jumpDuration, 0, 1);
            this.jumpLift = this.getJumpLift(jumpProgress);
            if (jumpProgress >= 1) {
              this.jumpTime = 0;
              this.jumpLift = 0;
              jumpProgress = 0;
            }
          }

          const targetX = this.laneX(this.targetLane, this.playerBaseY);
          const laneDelta = targetX - this.player.x;
          this.player.x = Phaser.Math.Linear(this.player.x, targetX, 0.24);
          this.player.y = this.playerBaseY - this.jumpLift;

          const laneLean = Phaser.Math.Clamp(laneDelta * 0.06, -13, 13);
          const jumpKick = this.jumpLift > 0 ? Math.sin(jumpProgress * Math.PI * 2) * -8 : 0;
          const speedBob = this.status === "playing" ? Math.sin(this.time.now * 0.018) * 1.4 : 0;

          this.player.setAngle(laneLean + jumpKick);
          this.playerSprite.setAngle(jumpKick * 0.45);
          this.playerSprite.setY(6 + speedBob - Math.max(0, jumpKick * 0.15));
          this.playerSprite.setScale(0.36 + this.jumpLift * 0.00032);
          this.playerShadow.setScale(1 + this.jumpLift * 0.003, 1 - this.jumpLift * 0.0034);
          this.playerShadow.setAlpha(Phaser.Math.Clamp(0.38 - this.jumpLift * 0.0023, 0.1, 0.38));
          this.drawPlayerActionFx(laneLean, jumpProgress);

          if (Math.abs(this.player.x - targetX) < 2) {
            this.playerLane = this.targetLane;
          }
        }

        private spawnObstacle() {
          const lane = Phaser.Math.Between(0, 2);
          const roll = Phaser.Math.Between(0, 99);
          const kind = roll < 42 ? "cone" : roll < 72 ? "barrier" : "rail";
          const sprite = this.createObstacle(kind);
          const obstacle = { lane, y: this.horizonY + 14, kind, sprite };
          this.obstacles.push(obstacle);
          this.placeObstacle(obstacle);
        }

        private checkCollisions() {
          for (const obstacle of this.obstacles) {
            const dy = Math.abs(obstacle.y - this.playerBaseY);
            if (dy > 38) {
              continue;
            }

            const dx = Math.abs(obstacle.sprite.x - this.player.x);
            const canClear = (obstacle.kind === "cone" || obstacle.kind === "rail") && this.jumpLift > 38;

            if (dx < 44 && !canClear) {
              this.crash();
              return;
            }
          }
        }

        private emitHud(force = false) {
          if (!force) {
            return;
          }
          this.lastHudTime = this.time.now;
          window.dispatchEvent(
            new CustomEvent<HudState>("skate-runner:hud", {
              detail: {
                score: Math.floor(this.score),
                best: this.best,
                speed: Math.round(this.speed / 10),
                status: this.status
              }
            })
          );
        }

        private getJumpLift(progress: number) {
          const maxLift = 138;

          if (progress < 0.2) {
            return Phaser.Math.Easing.Cubic.Out(progress / 0.2) * maxLift;
          }

          if (progress < 0.68) {
            return maxLift - Math.sin((progress - 0.2) * Math.PI * 4) * 5;
          }

          return Phaser.Math.Easing.Cubic.In(1 - (progress - 0.68) / 0.32) * maxLift;
        }

        private laneX(lane: number, y: number) {
          const depth = Phaser.Math.Clamp((y - this.horizonY) / (this.bottomY - this.horizonY), 0, 1);
          const spread = 0.28 + depth * 0.72;
          return this.width / 2 + (lane - 1) * this.laneWidth * spread;
        }

        private placeObstacle(obstacle: { lane: number; y: number; kind: string; sprite: any }) {
          const depth = Phaser.Math.Clamp((obstacle.y - this.horizonY) / (this.bottomY - this.horizonY), 0, 1);
          const scale = 0.38 + depth * 0.94;
          obstacle.sprite.setPosition(this.laneX(obstacle.lane, obstacle.y), obstacle.y);
          obstacle.sprite.setScale(scale);
          obstacle.sprite.setDepth(Math.floor(obstacle.y));
        }

        private drawWorld() {
          this.skyline.clear();
          this.skyline.fillStyle(0x101820, 1);
          this.skyline.fillRect(0, 0, this.width, this.height);
          this.skyline.fillStyle(0x1f3443, 1);
          for (let i = 0; i < 7; i += 1) {
            const buildingWidth = 48 + (i % 3) * 12;
            const x = i * 68 - 18;
            const height = 58 + ((i * 43) % 76);
            this.skyline.fillRect(x, this.horizonY - height + 18, buildingWidth, height);
          }
          this.skyline.fillStyle(0xff5c9a, 0.72);
          this.skyline.fillCircle(this.width - 74, 78, 26);
          this.skyline.fillStyle(0x43d7ff, 0.18);
          this.skyline.fillRect(0, this.horizonY + 2, this.width, 14);

          this.road.clear();
          this.road.fillStyle(0x111820, 1);
          this.road.fillRect(0, this.horizonY, this.width, this.height - this.horizonY);
          this.road.fillStyle(0x242d38, 1);
          this.road.fillPoints(
            [
              { x: this.width / 2 - 72, y: this.horizonY },
              { x: this.width / 2 + 72, y: this.horizonY },
              { x: this.width + 76, y: this.bottomY },
              { x: -76, y: this.bottomY }
            ],
            true
          );
          this.road.lineStyle(6, 0xff5c9a, 0.74);
          this.road.beginPath();
          this.road.moveTo(this.width / 2 - 72, this.horizonY);
          this.road.lineTo(-76, this.bottomY);
          this.road.moveTo(this.width / 2 + 72, this.horizonY);
          this.road.lineTo(this.width + 76, this.bottomY);
          this.road.strokePath();

          for (const split of [-0.5, 0.5]) {
            const topX = this.width / 2 + split * this.laneWidth * 0.28;
            const bottomX = this.width / 2 + split * this.laneWidth;
            for (let y = this.horizonY + ((this.dashOffset * 1.2) % 62); y < this.bottomY; y += 62) {
              const y2 = Math.min(y + 34, this.bottomY);
              const t1 = Phaser.Math.Clamp((y - this.horizonY) / (this.bottomY - this.horizonY), 0, 1);
              const t2 = Phaser.Math.Clamp((y2 - this.horizonY) / (this.bottomY - this.horizonY), 0, 1);
              this.road.lineStyle(3 + t1 * 4, 0xf8fbff, 0.48);
              this.road.beginPath();
              this.road.moveTo(Phaser.Math.Linear(topX, bottomX, t1), y);
              this.road.lineTo(Phaser.Math.Linear(topX, bottomX, t2), y2);
              this.road.strokePath();
            }
          }
        }

        private createPlayer() {
          const container = this.add.container(0, 0);
          this.playerShadow = this.add.ellipse(0, 36, 86, 24, 0x02070d, 0.38);
          this.playerFx = this.add.graphics();
          this.playerSprite = this.add.image(0, 6, "skateGirl");
          this.playerSprite.setOrigin(0.5, 0.84);
          this.playerSprite.setScale(0.36);

          container.add([this.playerShadow, this.playerFx, this.playerSprite]);
          container.setDepth(900);
          return container;
        }

        private drawPlayerActionFx(laneLean: number, jumpProgress: number) {
          this.playerFx.clear();

          if (this.status !== "playing") {
            return;
          }

          const laneIntensity = Phaser.Math.Clamp(Math.abs(laneLean) / 13, 0, 1);
          if (laneIntensity > 0.18) {
            const side = laneLean > 0 ? -1 : 1;
            this.playerFx.lineStyle(3, 0x43d7ff, 0.34 * laneIntensity);
            this.playerFx.beginPath();
            this.playerFx.moveTo(side * 38, 24);
            this.playerFx.lineTo(side * 66, 52);
            this.playerFx.moveTo(side * 22, 43);
            this.playerFx.lineTo(side * 50, 70);
            this.playerFx.strokePath();
          }

          if (this.jumpLift > 10) {
            const alpha = Math.sin(jumpProgress * Math.PI);
            this.playerFx.lineStyle(4, 0xb8ff5a, 0.38 * alpha);
            this.drawQuadraticTrail(-42, 44, 0, 84 + this.jumpLift * 0.2, 42, 44);
            this.playerFx.lineStyle(2, 0xf8fbff, 0.32 * alpha);
            this.drawQuadraticTrail(-32, 58, 0, 96 + this.jumpLift * 0.16, 32, 58);
          }
        }

        private drawQuadraticTrail(
          startX: number,
          startY: number,
          controlX: number,
          controlY: number,
          endX: number,
          endY: number
        ) {
          this.playerFx.beginPath();

          for (let i = 0; i <= 10; i += 1) {
            const t = i / 10;
            const inv = 1 - t;
            const x = inv * inv * startX + 2 * inv * t * controlX + t * t * endX;
            const y = inv * inv * startY + 2 * inv * t * controlY + t * t * endY;

            if (i === 0) {
              this.playerFx.moveTo(x, y);
            } else {
              this.playerFx.lineTo(x, y);
            }
          }

          this.playerFx.strokePath();
        }

        private createObstacle(kind: string) {
          const container = this.add.container(0, 0);
          const g = this.add.graphics();

          if (kind === "cone") {
            g.fillStyle(0xff8a3d, 1);
            g.fillTriangle(0, -36, -28, 28, 28, 28);
            g.fillStyle(0xf8fbff, 1);
            g.fillRect(-14, -2, 28, 7);
            g.fillStyle(0x111820, 1);
            g.fillRoundedRect(-36, 24, 72, 12, 4);
          } else if (kind === "barrier") {
            g.fillStyle(0x111820, 1);
            g.fillRoundedRect(-50, -58, 100, 106, 10);
            g.fillStyle(0xff4b4b, 1);
            g.fillRoundedRect(-40, -46, 80, 18, 6);
            g.fillStyle(0xf8fbff, 1);
            g.fillRoundedRect(-40, -16, 80, 16, 6);
            g.fillStyle(0xff4b4b, 1);
            g.fillRoundedRect(-40, 14, 80, 18, 6);
            g.fillStyle(0xffc857, 1);
            g.fillRoundedRect(-24, 38, 48, 10, 4);
          } else {
            g.lineStyle(10, 0xb8ff5a, 1);
            g.beginPath();
            g.moveTo(-42, 24);
            g.lineTo(-16, -30);
            g.lineTo(16, -30);
            g.lineTo(42, 24);
            g.strokePath();
            g.lineStyle(6, 0xf8fbff, 1);
            g.beginPath();
            g.moveTo(-24, 0);
            g.lineTo(24, 0);
            g.strokePath();
          }

          container.add(g);
          return container;
        }
      }

      if (disposed || !mountRef.current) {
        return;
      }

      const game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: mountRef.current,
        width: 430,
        height: 760,
        backgroundColor: "#101820",
        scale: {
          mode: Phaser.Scale.FIT,
          autoCenter: Phaser.Scale.CENTER_BOTH,
          width: 430,
          height: 760
        },
        render: {
          antialias: true,
          pixelArt: false
        },
        scene: SkateRunnerScene
      });

      gameRef.current = game;
    }

    bootGame();

    return () => {
      disposed = true;
      gameRef.current?.destroy(true);
      gameRef.current = null;
    };
  }, []);

  const control = useCallback((action: ControlAction) => sendControl(action), []);
  const handlePointerDown = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("button")) {
      return;
    }

    swipeStartRef.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }, []);

  const handlePointerUp = useCallback((event: React.PointerEvent<HTMLElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;

    if (!start) {
      return;
    }

    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);
    const swipeThreshold = 42;

    if (absX >= swipeThreshold && absX > absY) {
      control(dx > 0 ? "right" : "left");
      return;
    }

    if (dy <= -swipeThreshold && absY > absX * 0.8) {
      control("jump");
    }
  }, [control]);

  const paused = hud.status === "paused";
  const canShowStart = hud.status === "ready";
  const crashed = hud.status === "crashed";

  return (
    <section
      className="game-shell"
      aria-label="Skate Runner"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        swipeStartRef.current = null;
      }}
    >
      <div ref={mountRef} className="game-frame" />

      <div className="hud">
        <div className="hud-top">
          <div className="score-strip" aria-live="polite">
            <div className="stat">
              <span>Score</span>
              <strong>{hud.score}</strong>
            </div>
            <div className="stat">
              <span>Best</span>
              <strong>{hud.best}</strong>
            </div>
            <div className="stat">
              <span>Speed</span>
              <strong>{hud.speed}</strong>
            </div>
          </div>

          <div className="action-row">
            <button
              className="icon-button"
              type="button"
              aria-label={paused ? "Resume" : "Pause"}
              title={paused ? "Resume" : "Pause"}
              onClick={() => control("pause")}
            >
              {paused ? <Play size={20} /> : <Pause size={20} />}
            </button>
            <button
              className="icon-button"
              type="button"
              aria-label="Restart"
              title="Restart"
              onClick={() => control("restart")}
            >
              <RotateCcw size={20} />
            </button>
          </div>
        </div>

        <div className="mobile-controls">
          <button className="mobile-button" type="button" aria-label="Left lane" onClick={() => control("left")}>
            <StepBack size={22} />
          </button>
          <button className="mobile-button" type="button" aria-label="Jump" onClick={() => control("jump")}>
            <ChevronsUp size={24} />
          </button>
          <button className="mobile-button" type="button" aria-label="Right lane" onClick={() => control("right")}>
            <StepForward size={22} />
          </button>
        </div>
      </div>

      {canShowStart && (
        <div className="center-card">
          <h1>Skate Runner</h1>
          <p>Ride three neon lanes, cut around barriers, and jump low street hazards before the course speeds up.</p>
          <button className="primary-button" type="button" onClick={() => control("start")}>
            <Play size={18} />
            Start Run
          </button>
        </div>
      )}

      {crashed && (
        <div className="center-card">
          <h2>Run Over</h2>
          <p>Score {hud.score}. Switch lanes earlier when barriers cluster near the horizon.</p>
          <button className="primary-button" type="button" onClick={() => control("restart")}>
            <RotateCcw size={18} />
            Try Again
          </button>
        </div>
      )}
    </section>
  );
}
