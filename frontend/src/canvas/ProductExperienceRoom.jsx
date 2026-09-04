import { Component, Suspense, useLayoutEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import { enableModelShadows } from "./modelShadows.js";

const disableRaycast = () => null;

export function ProductExperienceRoom({ onCollisionRoot, onError, onReady, retryToken = 0, timedOut = false, url }) {
  if (!url || timedOut) return null;
  return (
    <RoomErrorBoundary key={`${url}:${retryToken}`} onError={onError} url={url}>
      <Suspense fallback={null}>
        <LoadedRoom onCollisionRoot={onCollisionRoot} onReady={onReady} url={url} />
      </Suspense>
    </RoomErrorBoundary>
  );
}

function LoadedRoom({ onCollisionRoot, onReady, url }) {
  const { scene } = useGLTF(url);
  const room = useMemo(() => {
    const clone = scene.clone(true);
    enableModelShadows(clone);
    clone.traverse((object) => { object.raycast = disableRaycast; });
    return clone;
  }, [scene]);
  useLayoutEffect(() => { onCollisionRoot?.(room); onReady?.(url); return () => onCollisionRoot?.(null); }, [onCollisionRoot, onReady, room, url]);
  return <primitive object={room} />;
}

class RoomErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(previousProps) {
    if (previousProps.url !== this.props.url) this.setState({ error: null });
  }

  componentDidCatch(error) {
    useGLTF.clear?.(this.props.url);
    this.props.onError?.(error);
  }

  render() {
    return this.state.error ? null : this.props.children;
  }
}
