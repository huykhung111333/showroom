import { useShowroomStore } from "../stores/showroomStore";

const EMPTY_TOUR_STEPS = [];

export function GuidedTourControls({ showStartButton = true }) {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const tourAvailable = useShowroomStore((state) => state.tourAvailable);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const currentTourStepIndex = useShowroomStore(
    (state) => state.currentTourStepIndex
  );
  const startTour = useShowroomStore((state) => state.startTour);
  const nextTourStep = useShowroomStore((state) => state.nextTourStep);
  const previousTourStep = useShowroomStore((state) => state.previousTourStep);
  const exitTour = useShowroomStore((state) => state.exitTour);
  const tourSteps = useShowroomStore(
    (state) => state.showroomConfig?.tourSteps ?? EMPTY_TOUR_STEPS,
  );

  if (!isTourActive) {
    if (!tourAvailable || !showStartButton || cameraMode === "walk" || isIntroActive || tourSteps.length === 0) {
      return null;
    }

    return (
      <button className="start-tour-button" type="button" onClick={startTour}>
        Start Tour
      </button>
    );
  }

  const step = tourSteps[currentTourStepIndex];

  if (!step) {
    return null;
  }

  const isFirstStep = currentTourStepIndex === 0;
  const isLastStep = currentTourStepIndex === tourSteps.length - 1;

  return (
    <aside className="guided-tour-controls" aria-live="polite">
      <div className="tour-step-count">
        {currentTourStepIndex + 1} / {tourSteps.length}
      </div>
      <h2>{step.title}</h2>
      <p>{step.description}</p>
      <div className="tour-actions">
        <button
          type="button"
          disabled={isFirstStep}
          onClick={previousTourStep}
        >
          Previous
        </button>
        <button type="button" onClick={exitTour}>
          Exit Tour
        </button>
        <button type="button" disabled={isLastStep} onClick={nextTourStep}>
          Next
        </button>
      </div>
    </aside>
  );
}
