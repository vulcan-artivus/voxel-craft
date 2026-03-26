"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import * as THREE from "three";
import VoxelWorld, { BlockType, type BlockTypeValue } from "../engine/VoxelWorld";
import PlayerController from "../engine/PlayerController";
import { createBlockAtlasTexture } from "../engine/blockTextures";

const BLOCK_TYPES = [
  { id: 1, name: "Grass", color: "#4CAF50" },
  { id: 2, name: "Dirt", color: "#8B6914" },
  { id: 3, name: "Stone", color: "#808080" },
  { id: 4, name: "Sand", color: "#F4E4A0" },
  { id: 5, name: "Wood", color: "#8B5A2B" },
  { id: 6, name: "Leaves", color: "#2E7D32" },
  { id: 7, name: "Water", color: "#2196F3" },
  { id: 8, name: "Gravel", color: "#8C8984" },
];

const PLAYER_EYE_HEIGHT = 1.7;

function isPassable(block: number): boolean {
  return block === BlockType.AIR || block === BlockType.WATER;
}

function clearSpawnCanopy(world: VoxelWorld, x: number, y: number, z: number): void {
  for (let oy = 0; oy < 3; oy++) {
    for (let oz = -1; oz <= 1; oz++) {
      for (let ox = -1; ox <= 1; ox++) {
        const tx = x + ox;
        const ty = y + oy;
        const tz = z + oz;
        if (world.getBlock(tx, ty, tz) === BlockType.LEAVES) {
          world.setBlock(tx, ty, tz, BlockType.AIR);
        }
      }
    }
  }
}

function findSpawnPoint(world: VoxelWorld): THREE.Vector3 {
  const { x: sizeX, y: sizeY, z: sizeZ } = world.getDimensions();
  const centerX = Math.floor(sizeX / 2);
  const centerZ = Math.floor(sizeZ / 2);
  const maxRadius = Math.max(sizeX, sizeZ);

  for (let radius = 0; radius <= maxRadius; radius++) {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (radius > 0 && Math.abs(dx) !== radius && Math.abs(dz) !== radius) {
          continue;
        }

        const x = centerX + dx;
        const z = centerZ + dz;
        if (x < 1 || z < 1 || x >= sizeX - 1 || z >= sizeZ - 1) {
          continue;
        }

        for (let y = sizeY - 3; y >= 1; y--) {
          const ground = world.getBlock(x, y, z);
          if (ground === BlockType.AIR || ground === BlockType.WATER || ground === BlockType.LEAVES) {
            continue;
          }

          const head1 = world.getBlock(x, y + 1, z);
          const head2 = world.getBlock(x, y + 2, z);
          if (isPassable(head1) && isPassable(head2)) {
            clearSpawnCanopy(world, x, y + 1, z);
            return new THREE.Vector3(x + 0.5, y + 1 + PLAYER_EYE_HEIGHT, z + 0.5);
          }
        }
      }
    }
  }

  return new THREE.Vector3(centerX + 0.5, sizeY - 2, centerZ + 0.5);
}

export default function VoxelGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const worldRef = useRef<VoxelWorld | null>(null);
  const controllerRef = useRef<PlayerController | null>(null);
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  const materialRef = useRef<THREE.MeshLambertMaterial | null>(null);
  const meshRef = useRef<THREE.Mesh | null>(null);
  const rafRef = useRef<number>(0);
  const fpsFrames = useRef<number[]>([]);

  const [isLocked, setIsLocked] = useState(false);
  const [selectedBlock, setSelectedBlock] = useState(1);
  const [fps, setFps] = useState(0);

  const regenerateMesh = useCallback(() => {
    const scene = sceneRef.current;
    const world = worldRef.current;
    if (!scene || !world) return;

    if (meshRef.current) {
      meshRef.current.geometry.dispose();
      scene.remove(meshRef.current);
      meshRef.current = null;
    }

    const geometry = world.generateMesh();
    const material =
      materialRef.current ??
      new THREE.MeshLambertMaterial({
        map: textureRef.current ?? null,
        vertexColors: true,
        alphaTest: 0.5,
      });

    materialRef.current = material;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshRef.current = mesh;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // --- Renderer ---
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
    });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    // --- Camera ---
    const camera = new THREE.PerspectiveCamera(
      75,
      window.innerWidth / window.innerHeight,
      0.1,
      200
    );
    camera.position.set(16, 40, 16);
    cameraRef.current = camera;

    // --- Scene ---
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8fcbff);
    scene.fog = new THREE.Fog(0x8fcbff, 55, 165);
    sceneRef.current = scene;

    // --- Lights ---
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(50, 80, 50);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 200;
    sun.shadow.camera.left = -64;
    sun.shadow.camera.right = 64;
    sun.shadow.camera.top = 64;
    sun.shadow.camera.bottom = -64;
    scene.add(sun);

    const ambient = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0x95d2ff, 0x4f6846, 0.4);
    scene.add(hemi);

    // --- World ---
    const world = new VoxelWorld();
    worldRef.current = world;

    const spawn = findSpawnPoint(world);
    camera.position.copy(spawn);

    const atlasTexture = createBlockAtlasTexture();
    textureRef.current = atlasTexture;

    const sharedMaterial = new THREE.MeshLambertMaterial({
      map: atlasTexture,
      vertexColors: true,
      alphaTest: 0.5,
    });
    materialRef.current = sharedMaterial;

    // --- Initial mesh ---
    const geometry = world.generateMesh();
    const mesh = new THREE.Mesh(geometry, sharedMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshRef.current = mesh;

    // --- Player controller ---
    const controller = new PlayerController(camera, canvas);
    controllerRef.current = controller;

    controller.onBlockRemove = (x, y, z) => {
      const removed = world.removeBlock(x, y, z);
      if (removed !== BlockType.AIR) {
        regenerateMesh();
      }
    };

    controller.onBlockPlace = (x, y, z, type) => {
      const normalizedType = Math.max(BlockType.GRASS, Math.min(BlockType.GRAVEL, Math.floor(type))) as BlockTypeValue;
      if (world.addBlock(x, y, z, normalizedType)) {
        regenerateMesh();
      }
    };

    // --- Pointer lock ---
    const onLockChange = () => {
      setIsLocked(document.pointerLockElement === canvas);
    };
    document.addEventListener("pointerlockchange", onLockChange);

    // --- Resize ---
    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);

    // --- Game loop ---
    let lastTime = performance.now();

    const loop = (now: number) => {
      rafRef.current = requestAnimationFrame(loop);

      // FPS tracking
      fpsFrames.current.push(now);
      while (
        fpsFrames.current.length > 0 &&
        fpsFrames.current[0] <= now - 1000
      ) {
        fpsFrames.current.shift();
      }
      // Update FPS display twice per second to avoid excessive re-renders
      if (Math.floor(now / 500) !== Math.floor(lastTime / 500)) {
        setFps(fpsFrames.current.length);
      }

      lastTime = now;

      controller.update(world);
      renderer.render(scene, camera);
    };

    rafRef.current = requestAnimationFrame(loop);

    // --- Cleanup ---
    return () => {
      cancelAnimationFrame(rafRef.current);
      document.removeEventListener("pointerlockchange", onLockChange);
      window.removeEventListener("resize", onResize);

      controller.dispose();

      if (meshRef.current) {
        meshRef.current.geometry.dispose();
        scene.remove(meshRef.current);
        meshRef.current = null;
      }

      if (materialRef.current) {
        materialRef.current.dispose();
        materialRef.current = null;
      }

      if (textureRef.current) {
        textureRef.current.dispose();
        textureRef.current = null;
      }

      if (worldRef.current) {
        worldRef.current.dispose();
        worldRef.current = null;
      }

      renderer.dispose();
    };
  }, [regenerateMesh]);

  // Sync selected block to controller
  useEffect(() => {
    if (controllerRef.current) {
      controllerRef.current.selectedBlockType = selectedBlock;
    }
  }, [selectedBlock]);

  const handleCanvasClick = () => {
    const canvas = canvasRef.current;
    if (canvas && document.pointerLockElement !== canvas) {
      canvas.requestPointerLock();
    }
  };

  // Keyboard block selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const num = parseInt(e.key);
      if (num >= 1 && num <= 8) {
        setSelectedBlock(num);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      {/* Three.js Canvas */}
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasClick}
        onClick={handleCanvasClick}
        style={{
          position: "fixed",
          top: 0,
          left: 0,
          width: "100vw",
          height: "100vh",
          display: "block",
          cursor: isLocked ? "none" : "pointer",
        }}
      />

      {/* Click to Play Overlay */}
      {!isLocked && (
        <div
          onPointerDown={handleCanvasClick}
          onClick={handleCanvasClick}
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            width: "100vw",
            height: "100vh",
            display: "grid",
            placeItems: "center",
            background:
              "radial-gradient(circle at 50% 30%, rgba(26, 46, 74, 0.3), rgba(6, 10, 18, 0.75))",
            zIndex: 100,
            cursor: "pointer",
          }}
        >
          <div
            style={{
              textAlign: "center",
              color: "#fff",
              fontFamily: "'Inter', 'Segoe UI', system-ui, sans-serif",
              padding: "28px 32px",
              borderRadius: "16px",
              background: "rgba(14, 18, 28, 0.54)",
              border: "1px solid rgba(255,255,255,0.15)",
              boxShadow: "0 24px 56px rgba(0,0,0,0.4)",
              backdropFilter: "blur(5px)",
            }}
          >
            <div
              style={{
                fontSize: "52px",
                fontWeight: 700,
                marginBottom: "16px",
                letterSpacing: "0.02em",
                textShadow: "0 4px 18px rgba(0,0,0,0.5)",
              }}
            >
              VoxelCraft
            </div>
            <div
              style={{
                fontSize: "20px",
                opacity: 0.9,
                textShadow: "0 1px 4px rgba(0,0,0,0.5)",
              }}
            >
              Click to play
            </div>
            <div
              style={{
                fontSize: "13px",
                opacity: 0.6,
                marginTop: "12px",
                lineHeight: 1.7,
              }}
            >
              WASD — Move &nbsp;|&nbsp; Space — Jump &nbsp;|&nbsp; Mouse — Look
              <br />
              Click/Tap — Break &nbsp;|&nbsp; Ctrl+Click or Two-Finger Click — Place
              <br />
              E — Break &nbsp;|&nbsp; Q — Place &nbsp;|&nbsp; 1-8 — Select Block
            </div>
          </div>
        </div>
      )}

      {/* HUD — only visible when pointer is locked */}
      {isLocked && (
        <>
          {/* FPS Counter */}
          <div
            style={{
              position: "fixed",
              top: 8,
              left: 10,
              color: "#fff",
              fontFamily: "monospace",
              fontSize: "14px",
              zIndex: 50,
              textShadow: "1px 1px 2px rgba(0,0,0,0.8)",
              pointerEvents: "none",
              userSelect: "none",
            }}
          >
            {fps} FPS
          </div>

          {/* Crosshair */}
          <div
            style={{
              position: "fixed",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              zIndex: 50,
              pointerEvents: "none",
              userSelect: "none",
            }}
          >
            <div
              style={{
                position: "relative",
                width: "24px",
                height: "24px",
              }}
            >
              {/* Horizontal bar */}
              <div
                style={{
                  position: "absolute",
                  top: "50%",
                  left: "0",
                  width: "24px",
                  height: "2px",
                  marginTop: "-1px",
                  background: "#fff",
                  boxShadow: "0 0 3px rgba(0,0,0,0.9)",
                  borderRadius: "1px",
                }}
              />
              {/* Vertical bar */}
              <div
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "0",
                  width: "2px",
                  height: "24px",
                  marginLeft: "-1px",
                  background: "#fff",
                  boxShadow: "0 0 3px rgba(0,0,0,0.9)",
                  borderRadius: "1px",
                }}
              />
            </div>
          </div>

          {/* Hotbar */}
          <div
            style={{
              position: "fixed",
              bottom: 20,
              left: "50%",
              transform: "translateX(-50%)",
              display: "flex",
              gap: "4px",
              zIndex: 50,
              pointerEvents: "none",
              userSelect: "none",
            }}
          >
            {BLOCK_TYPES.map((block) => {
              const isSelected = block.id === selectedBlock;
              return (
                <div
                  key={block.id}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <div
                    style={{
                      width: "48px",
                      height: "48px",
                      background: block.color,
                      border: isSelected
                        ? "3px solid #fff"
                        : "2px solid rgba(255,255,255,0.3)",
                      borderRadius: "6px",
                      boxShadow: isSelected
                        ? "0 0 12px rgba(255,255,255,0.5), inset 0 0 8px rgba(255,255,255,0.2)"
                        : "0 2px 6px rgba(0,0,0,0.4)",
                      position: "relative",
                      transition: "border 0.1s, box-shadow 0.1s",
                    }}
                  >
                    {/* Key number */}
                    <span
                      style={{
                        position: "absolute",
                        top: "2px",
                        left: "4px",
                        fontSize: "11px",
                        fontWeight: 700,
                        color: "#fff",
                        fontFamily: "monospace",
                        textShadow: "0 1px 2px rgba(0,0,0,0.8)",
                      }}
                    >
                      {block.id}
                    </span>
                  </div>
                  <span
                    style={{
                      fontSize: "10px",
                      color: "#fff",
                      fontFamily: "'Segoe UI', system-ui, sans-serif",
                      fontWeight: isSelected ? 700 : 400,
                      textShadow: "0 1px 3px rgba(0,0,0,0.9)",
                      opacity: isSelected ? 1 : 0.7,
                    }}
                  >
                    {block.name}
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
