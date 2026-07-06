export function enableModelShadows(root) {
  root?.traverse?.((object) => {
    if (!object?.isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
  });
  return root;
}
