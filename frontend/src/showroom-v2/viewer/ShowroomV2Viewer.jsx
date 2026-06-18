import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { PointerLockControls, useProgress } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import { Share2, Shield, ShieldOff } from "lucide-react";
import { Vector2, Vector3 } from "three";

import { isAbortError, loadEnvironments } from "../../api/showroomApi";
import {
  DEFAULT_ENVIRONMENT_ID,
  ENVIRONMENTS,
  isValidEnvironmentId,
} from "../../config/environmentConfig";
import { fetchShowroom } from "../../api/showroomsV2Api";
import { useKeyboardMovement } from "../../hooks/useKeyboardMovement";
import { useShowroomV2ViewerStore } from "../../stores/showroomV2ViewerStore";
import { getMovementBounds, getWalkSpeed } from "../roomGeometry";
import { ShowroomV2Scene } from "../ShowroomV2Scene";
import { ProductModalOverlay } from "./ProductModalOverlay";

const PLAYER_EYE_HEIGHT = 1.7;
const INTERACTION_DISTANCE = 8; // max raycast distance to interactive product
const VIEWER_LOADING_HIDE_DELAY_MS = 250;

// ─── FPS movement (inside Canvas) ─────────────────────────────────────────────

function FpsMovement({ spawnPosition, spawnDirection, collisionEnabled, roomConfig, spaceType }) {
  const { camera } = useThree();
  const isModalOpen = useShowroomV2ViewerStore((s) => s.activePlacementId !== null);
  const movement = useKeyboardMovement({ enabled: !isModalOpen });
  const hasSpawned = useRef(false);
  // useRef for mutable scratch vectors avoids lint immutability violations on useMemo results.
  const dirRef = useRef(new Vector3());
  const sideRef = useRef(new Vector3());
  const upRef = useRef(new Vector3(0, 1, 0));
  const displacementRef = useRef(new Vector3());

  // Snap camera to spawn point once and orient to spawn direction
  useEffect(() => {
    if (hasSpawned.current) return;
    hasSpawned.current = true;
    const [sx, sy, sz] = spawnPosition ?? [0, PLAYER_EYE_HEIGHT, 4];
    // BUG-013 fix: use configured spawn Y, not hardcoded 1.7
    const eyeY = typeof sy === "number" && Number.isFinite(sy) ? sy : PLAYER_EYE_HEIGHT;
    camera.position.set(sx, eyeY, sz);

    // Apply spawn direction as initial camera look
    const [dx, dy, dz] = spawnDirection ?? [0, 0, -1];
    camera.lookAt(sx + dx * 10, eyeY + (dy ?? 0) * 10, sz + dz * 10);
    camera.updateMatrixWorld(true);
  }, [camera, spawnPosition, spawnDirection]);

  const roomBounds = useMemo(
    () => getMovementBounds(spaceType, roomConfig, collisionEnabled),
    [spaceType, roomConfig, collisionEnabled],
  );
  const moveSpeed = getWalkSpeed(roomConfig);

  useFrame((_, delta) => {
    if (!movement.forward && !movement.backward && !movement.left && !movement.right) return;

    const dir = dirRef.current;
    const side = sideRef.current;
    const up = upRef.current;
    const displacement = displacementRef.current;

    camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    side.crossVectors(dir, up).normalize();

    displacement.set(0, 0, 0);
    if (movement.forward) displacement.add(dir);
    if (movement.backward) displacement.sub(dir);
    if (movement.left) displacement.sub(side);
    if (movement.right) displacement.add(side);

    if (displacement.lengthSq() > 0) {
      displacement.normalize().multiplyScalar(moveSpeed * delta);
      const nextX = camera.position.x + displacement.x;
      const nextZ = camera.position.z + displacement.z;

      const clampedX = roomBounds
        ? Math.max(roomBounds.minX, Math.min(roomBounds.maxX, nextX))
        : nextX;
      const clampedZ = roomBounds
        ? Math.max(roomBounds.minZ, Math.min(roomBounds.maxZ, nextZ))
        : nextZ;
      camera.position.set(clampedX, camera.position.y, clampedZ);
    }
  });

  return null;
}

// ─── Center-screen raycaster for FPS mode ─────────────────────────────────────

function FpsCrosshairRaycaster({ placements, isLocked }) {
  const { raycaster, camera, scene } = useThree();
  const centerNdc = useMemo(() => new Vector2(0, 0), []);
  const lastHoveredId = useRef(null);
  const interactivePlacements = useMemo(
    () => placements.filter((p) => p.isInteractive !== false),
    [placements],
  );

  useFrame(() => {
    if (!isLocked) {
      if (lastHoveredId.current !== null) {
        useShowroomV2ViewerStore.getState().clearHover();
        lastHoveredId.current = null;
      }
      return;
    }

    raycaster.setFromCamera(centerNdc, camera);

    const meshPairs = [];
    interactivePlacements.forEach((p) => {
      const group = scene.getObjectByName(`placement-${p.id}`);
      if (group) {
        group.traverse((obj) => {
          if (obj.isMesh) meshPairs.push({ mesh: obj, id: p.id });
        });
      }
    });

    const intersects = raycaster.intersectObjects(meshPairs.map((m) => m.mesh), false);
    const hit = intersects[0];
    const hitId = hit && hit.distance <= INTERACTION_DISTANCE
      ? (meshPairs.find((m) => m.mesh === hit.object)?.id ?? null)
      : null;

    if (hitId !== lastHoveredId.current) {
      lastHoveredId.current = hitId;
      if (hitId) {
        useShowroomV2ViewerStore.getState().setHoveredPlacement(hitId);
      } else {
        useShowroomV2ViewerStore.getState().clearHover();
      }
    }
  });

  return null;
}

function SceneReadySignal({ onReady }) {
  const hasReported = useRef(false);

  useFrame(() => {
    if (hasReported.current) return;
    hasReported.current = true;
    onReady();
  });

  return null;
}

// ─── Scene inside Canvas ──────────────────────────────────────────────────────

function ViewerScene({ showroom, placements, environmentId, spawnPosition, spawnDirection, isLocked, onLock, onUnlock, onClickInteract, onRelockClear }) {
  const hoveredPlacementId = useShowroomV2ViewerStore((s) => s.hoveredPlacementId);
  const collisionEnabled = useShowroomV2ViewerStore((s) => s.collisionEnabled);
  const activePlacementId = useShowroomV2ViewerStore((s) => s.activePlacementId);

  return (
    <>
      {/* Unmount while modal is open — prevents PointerLockControls from re-locking on canvas click */}
      {!activePlacementId && (
        <PointerLockControls onLock={() => { onLock(); onRelockClear(); }} onUnlock={onUnlock} />
      )}
      <FpsMovement
        spawnPosition={spawnPosition}
        spawnDirection={spawnDirection}
        collisionEnabled={collisionEnabled}
        roomConfig={showroom?.roomConfig}
        spaceType={showroom?.spaceType}
      />
      <FpsCrosshairRaycaster placements={placements} isLocked={isLocked} />
      <ShowroomV2Scene
        showroom={showroom}
        placements={placements}
        environmentId={environmentId}
        mode="viewer"
        hoveredPlacementId={hoveredPlacementId}
        onPlacementClick={onClickInteract}
      />
    </>
  );
}

// ─── HUD overlay ──────────────────────────────────────────────────────────────

function ViewerHud({ isLocked, hoveredPlacement, collisionEnabled, onToggleCollision, needsRelockPrompt }) {
  return (
    <>
      {/* Crosshair — only when pointer-locked */}
      {isLocked && (
        <div className={`v2-crosshair${hoveredPlacement ? " v2-crosshair--active" : ""}`} aria-hidden="true">
          <span />
          <span />
        </div>
      )}

      {/* Hovered product label */}
      {isLocked && hoveredPlacement && (
        <div className="v2-hover-label">
          {hoveredPlacement.instanceLabel || hoveredPlacement.product?.name}
          <span className="v2-hover-hint">Click to open</span>
        </div>
      )}

      {/* Re-lock prompt — shown after closing a product modal (BUG-012) */}
      {!isLocked && needsRelockPrompt && (
        <div className="v2-relock-hint" aria-live="polite">
          <p>Click anywhere to continue exploring</p>
          <p className="v2-hint-keys">ESC · mouse · WASD</p>
        </div>
      )}

      {/* Collision toggle — icon-only button; text is in aria-label and tooltip */}
      <button
        type="button"
        className={`v2-collision-btn${collisionEnabled ? " v2-collision-btn--on" : ""}`}
        onClick={onToggleCollision}
        aria-label={collisionEnabled ? "Collision ON — click to disable" : "Collision OFF — click to enable"}
        title={collisionEnabled ? "Collision ON — click to disable" : "Collision OFF — click to enable"}
      >
        {collisionEnabled ? <Shield size={16} aria-hidden="true" /> : <ShieldOff size={16} aria-hidden="true" />}
      </button>
    </>
  );
}

function ViewerLoadingOverlay({ sceneReady }) {
  const { active, item, loaded, progress, total } = useProgress();
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!sceneReady || active || hidden) {
      return undefined;
    }

    const timeoutId = window.setTimeout(() => {
      setHidden(true);
    }, VIEWER_LOADING_HIDE_DELAY_MS);

    return () => window.clearTimeout(timeoutId);
  }, [active, hidden, sceneReady]);

  if (hidden) {
    return null;
  }

  const displayProgress = active || progress > 0 ? progress : sceneReady ? 100 : 0;
  const roundedProgress = Math.round(displayProgress);

  return (
    <div
      className={`v2-viewer-loading-overlay${active ? " is-loading" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={`Loading showroom ${roundedProgress}%`}
    >
      <div className="v2-viewer-loading-content">
        <span className="v2-loading-spinner" aria-hidden="true" />
        <div className="v2-viewer-loading-title">Loading showroom</div>
        <div className="v2-viewer-loading-percent">{roundedProgress}%</div>
        <div
          className="v2-viewer-loading-track"
          role="progressbar"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={roundedProgress}
        >
          <div
            className="v2-viewer-loading-bar"
            style={{ transform: `scaleX(${displayProgress / 100})` }}
          />
        </div>
        <div className="v2-viewer-loading-detail">
          {active && total > 0
            ? `${loaded} of ${total} assets`
            : "Preparing 3D scene"}
          {active && item ? (
            <span className="v2-viewer-loading-item">{getAssetName(item)}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function getAssetName(item) {
  const pathWithoutQuery = item.split("?")[0];
  return pathWithoutQuery.split("/").pop() || "asset";
}

// ─── Persistent top bar ───────────────────────────────────────────────────────

function ViewerTopBar({
  showroomName,
  isLocked,
  environments,
  selectedEnvironmentId,
  onEnvironmentChange,
}) {
  const [copied, setCopied] = useState(false);

  function handleShare() {
    try {
      navigator.clipboard.writeText(window.location.href).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    } catch {
      // clipboard API unavailable (non-HTTPS or denied) — fail silently
    }
  }

  return (
    <div className={`v2-top-bar${isLocked ? " v2-top-bar--locked" : ""}`}>
      <a href="/showrooms" className="v2-back-link" aria-label="Back to showrooms list">
        ← Showrooms
      </a>

      {showroomName && (
        <span className="v2-top-bar-title">{showroomName}</span>
      )}

      <div className="v2-top-bar-actions">
        {environments.length > 0 && (
          <label className="v2-environment-select">
            <span>Environment</span>
            <select
              aria-label="Showroom environment"
              value={selectedEnvironmentId ?? ""}
              onChange={(event) => onEnvironmentChange(event.target.value)}
            >
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>
                  {environment.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="v2-share-btn"
          onClick={handleShare}
          title="Copy link to clipboard"
        >
          <Share2 size={13} aria-hidden="true" />
          Share
        </button>
        {copied && (
          <div className="v2-copy-toast" role="status">Link copied!</div>
        )}
      </div>
    </div>
  );
}

// ─── Entry gate (first-visit splash) ─────────────────────────────────────────

function EntryGate({ showroom, placements, onEnter }) {
  return (
    <div className="v2-entry-gate">
      <div className="v2-entry-card">
        <h1 className="v2-entry-title">{showroom?.name ?? "3D Showroom"}</h1>

        {showroom?.description && (
          <p className="v2-entry-description">{showroom.description}</p>
        )}

        {placements.length > 0 && (
          <p className="v2-entry-count">
            {placements.length} {placements.length === 1 ? "product" : "products"} to explore
          </p>
        )}

        <div className="v2-entry-keys">
          <span className="v2-key-pill">WASD</span>
          <span>move</span>
          <span className="v2-key-pill">Mouse</span>
          <span>look</span>
          <span className="v2-key-pill">ESC</span>
          <span>exit</span>
        </div>

        <button type="button" className="v2-entry-cta" onClick={onEnter}>
          Enter showroom →
        </button>
      </div>
    </div>
  );
}

// ─── Mobile guard ─────────────────────────────────────────────────────────────

function MobileGuard({ showroom }) {
  return (
    <div className="v2-mobile-guard">
      <h2>{showroom?.name ?? "3D Showroom"}</h2>
      <p>This experience requires a desktop browser with a keyboard and mouse.</p>
      <a href="/showrooms" className="v2-mobile-back">← Back to showrooms</a>
    </div>
  );
}

// ─── Main exported component ──────────────────────────────────────────────────

export function ShowroomV2Viewer({ showroomId, previewToken, preserveDrawingBuffer = false }) {
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [environmentState, setEnvironmentState] = useState({ loading: true, error: null });
  const [isLocked, setIsLocked] = useState(false);
  const [hasEntered, setHasEntered] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState(DEFAULT_ENVIRONMENT_ID);
  const isMobile = useMemo(() => window.matchMedia("(pointer: coarse)").matches, []);

  const init = useShowroomV2ViewerStore((s) => s.init);
  const showroom = useShowroomV2ViewerStore((s) => s.showroom);
  const placements = useShowroomV2ViewerStore((s) => s.placements);
  const hoveredPlacementId = useShowroomV2ViewerStore((s) => s.hoveredPlacementId);
  const activePlacementId = useShowroomV2ViewerStore((s) => s.activePlacementId);
  const collisionEnabled = useShowroomV2ViewerStore((s) => s.collisionEnabled);
  const openProductModal = useShowroomV2ViewerStore((s) => s.openProductModal);
  const closeProductModal = useShowroomV2ViewerStore((s) => s.closeProductModal);
  const toggleCollision = useShowroomV2ViewerStore((s) => s.toggleCollision);

  const needsRelockPrompt = useShowroomV2ViewerStore((s) => s.needsRelockPrompt);
  const setRelockPrompt = useShowroomV2ViewerStore((s) => s.setRelockPrompt);

  const hoveredPlacement = placements.find((p) => p.id === hoveredPlacementId) ?? null;
  const activePlacement = placements.find((p) => p.id === activePlacementId) ?? null;

  const spawnPoint = showroom?.roomConfig?.spawnPoint;
  const spawnPosition = spawnPoint?.position ?? null;
  const spawnDirection = spawnPoint?.direction ?? null;
  const assetLoadKey = `${showroomId}:${previewToken ?? ""}:${showroom?.updatedAt ?? ""}`;
  const activeEnvironmentId = isValidEnvironmentId(selectedEnvironmentId)
    ? selectedEnvironmentId
    : DEFAULT_ENVIRONMENT_ID;
  const availableEnvironments = ENVIRONMENTS;

  useEffect(() => {
    const controller = new AbortController();
    fetchShowroom(showroomId, previewToken, { signal: controller.signal })
      .then((data) => { init(data); setLoadState({ loading: false, error: null }); })
      .catch((err) => { if (err.name !== "AbortError") setLoadState({ loading: false, error: err }); });
    return () => controller.abort();
  }, [showroomId, previewToken, init]);

  useEffect(() => {
    const controller = new AbortController();

    loadEnvironments({ signal: controller.signal })
      .then((defaultEnvironmentId) => {
        setSelectedEnvironmentId((currentId) => {
          if (isValidEnvironmentId(currentId)) {
            return currentId;
          }
          return defaultEnvironmentId ?? DEFAULT_ENVIRONMENT_ID;
        });
        setEnvironmentState({ loading: false, error: null });
      })
      .catch((error) => {
        if (isAbortError(error)) {
          return;
        }
        setEnvironmentState({ loading: false, error });
      });

    return () => controller.abort();
  }, []);

  // Inject OG/social meta tags for link preview (SPA-only; requires JS execution).
  // Note: crawlers that don't execute JS won't see these tags — SSR would be needed
  // for full crawler support. Apps like Slack/Discord/iMessage do execute JS previews.
  useEffect(() => {
    if (!showroom) return;
    const prevTitle = document.title;
    document.title = showroom.name
      ? `${showroom.name} — FORM / SPACE Showroom`
      : "FORM / SPACE Showroom";

    function setMeta(property, content) {
      let el = document.querySelector(`meta[property="${property}"]`);
      if (!el) {
        el = document.createElement("meta");
        el.setAttribute("property", property);
        document.head.appendChild(el);
      }
      el.setAttribute("content", content ?? "");
      return el;
    }

    const injected = [
      setMeta("og:title", showroom.name ?? "FORM / SPACE Showroom"),
      setMeta("og:description", showroom.description ?? "Walk through a 3D product showroom"),
      setMeta("og:type", "website"),
      setMeta("og:url", window.location.href),
      ...(showroom.thumbnailUrl ? [setMeta("og:image", showroom.thumbnailUrl)] : []),
    ];

    return () => {
      document.title = prevTitle;
      injected.forEach((el) => el.remove());
    };
  }, [showroom]);

  function handleEnter() {
    const canvas = document.querySelector(".v2-viewer-shell canvas");
    canvas?.requestPointerLock();
  }

  function handleViewerClick(event) {
    if (!isLocked || activePlacementId || !hoveredPlacementId) return;

    const target = event.target;
    if (!(target instanceof Element)) return;
    if (
      target.closest(
        ".v2-top-bar, .v2-collision-btn, .v2-modal-overlay, .v2-entry-gate, .v2-enter-hint, .v2-relock-hint, .v2-empty-hint",
      )
    ) {
      return;
    }

    openProductModal(hoveredPlacementId);
  }

  if (loadState.loading) {
    return (
      <div className="v2-viewer-status v2-viewer-status--loading">
        <span className="v2-loading-spinner" aria-hidden="true" />
        <span>Loading showroom…</span>
      </div>
    );
  }

  if (loadState.error) {
    return (
      <div className="v2-viewer-status v2-viewer-status--error">
        {loadState.error.status === 404
          ? "This showroom is not available."
          : "Unable to load showroom. Please try again."}
      </div>
    );
  }

  if (isMobile) {
    return <MobileGuard showroom={showroom} />;
  }

  return (
    <div
      className="v2-viewer-shell"
      data-space-type={showroom?.spaceType ?? "BOUNDED_ROOM"}
      onClickCapture={handleViewerClick}
    >
      <Canvas
        shadows
        gl={{ antialias: true, preserveDrawingBuffer }}
        camera={{ fov: 75, near: 0.1, far: 200 }}
        style={{ width: "100%", height: "100%" }}
      >
        <ViewerScene
          showroom={showroom}
          placements={placements}
          environmentId={activeEnvironmentId}
          spawnPosition={spawnPosition}
          spawnDirection={spawnDirection}
          isLocked={isLocked}
          onLock={() => { setIsLocked(true); setHasEntered(true); }}
          onUnlock={() => setIsLocked(false)}
          onClickInteract={openProductModal}
          onRelockClear={() => setRelockPrompt(false)}
        />
        <SceneReadySignal onReady={() => setSceneReady(true)} />
      </Canvas>

      <ViewerLoadingOverlay key={assetLoadKey} sceneReady={sceneReady} />

      <ViewerTopBar
        showroomName={showroom?.name}
        isLocked={isLocked}
        environments={availableEnvironments}
        selectedEnvironmentId={activeEnvironmentId}
        onEnvironmentChange={setSelectedEnvironmentId}
      />

      <ViewerHud
        isLocked={isLocked}
        hoveredPlacement={hoveredPlacement}
        collisionEnabled={collisionEnabled}
        onToggleCollision={toggleCollision}
        needsRelockPrompt={needsRelockPrompt}
      />

      {/* Entry gate — shown before first pointer lock when showroom has products */}
      {!hasEntered && placements.length > 0 && (
        <EntryGate showroom={showroom} placements={placements} onEnter={handleEnter} />
      )}

      {/* Post-entry resume hint — shown after ESC (not after modal close) */}
      {hasEntered && !isLocked && !needsRelockPrompt && (
        <div className="v2-enter-hint">
          <p>Click to resume exploring</p>
          <p className="v2-hint-keys">WASD · mouse · ESC</p>
        </div>
      )}

      {/* Empty showroom hint — BUG-021 */}
      {!isLocked && !activePlacement && placements.length === 0 && (
        <div className="v2-empty-hint">
          <p>This showroom is currently empty.</p>
          <a href="/showrooms" className="v2-mobile-back">← Back to showrooms</a>
        </div>
      )}

      {!isLocked && environmentState.error && (
        <div className="v2-env-warning" role="status">
          Environment presets unavailable. Using neutral viewer lighting.
        </div>
      )}

      {activePlacement && (
        <ProductModalOverlay placement={activePlacement} onClose={closeProductModal} />
      )}
    </div>
  );
}
