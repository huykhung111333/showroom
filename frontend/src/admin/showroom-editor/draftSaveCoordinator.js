const SUCCESS_STATUS = "saved";

/**
 * Serializes Showroom draft writes without dropping an explicit Save/Publish
 * request that arrives while an ambient autosave is in progress.
 *
 * `saveOnce` owns storage, validation, and error presentation. It returns a
 * terminal status plus `needsFollowUp` when a newer local revision remains
 * dirty after that request settles.
 */
export function createSingleFlightSaveCoordinator({ saveOnce }) {
  let activeSave = null;
  let activeSaveIsAuto = null;
  let explicitSaveQueued = false;

  async function run() {
    while (true) {
      const auto = !explicitSaveQueued;
      activeSaveIsAuto = auto;
      explicitSaveQueued = false;
      const result = await saveOnce({ auto });

      if (result.status !== SUCCESS_STATUS) return result;
      if (result.needsFollowUp === true && !auto) explicitSaveQueued = true;
      if (result.needsFollowUp !== true && !explicitSaveQueued) return result;
    }
  }

  return function requestSave({ auto = false } = {}) {
    // A second explicit caller can join an explicit save already in flight.
    // Only an explicit request arriving behind an ambient autosave needs a
    // distinct follow-up pass so local captures are promoted safely.
    if (!auto && (!activeSave || activeSaveIsAuto)) explicitSaveQueued = true;
    if (!activeSave) {
      activeSave = run().finally(() => {
        activeSave = null;
        activeSaveIsAuto = null;
      });
    }
    return activeSave;
  };
}
