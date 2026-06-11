import { ENVIRONMENTS } from "../config/environmentConfig";
import { useShowroomStore } from "../stores/showroomStore";

export function EnvironmentSelector() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const selectedEnvironmentId = useShowroomStore(
    (state) => state.selectedEnvironmentId
  );
  const setSelectedEnvironment = useShowroomStore(
    (state) => state.setSelectedEnvironment
  );

  if (cameraMode === "walk" || isIntroActive || isTourActive) {
    return null;
  }

  return (
    <div className="environment-selector" aria-label="Showroom environment">
      {ENVIRONMENTS.map((environment) => (
        <button
          key={environment.id}
          className={
            selectedEnvironmentId === environment.id ? "is-active" : ""
          }
          type="button"
          aria-pressed={selectedEnvironmentId === environment.id}
          onClick={() => setSelectedEnvironment(environment.id)}
        >
          {environment.name}
        </button>
      ))}
    </div>
  );
}
