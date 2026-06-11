import { Suspense } from "react";
import { CameraController } from "../components/camera/CameraController";
import { EnvironmentManager } from "../components/environment/EnvironmentManager";
import { HotspotManager } from "../components/hotspot/HotspotManager";
import { Product } from "../components/product/Product";
import { Room } from "../components/room/Room";

export function Experience() {
  return (
    <Suspense fallback={null}>
      <>
        <EnvironmentManager />
        <Room />
        <Product />
        <HotspotManager />
        <CameraController />
      </>
    </Suspense>
  );
}
