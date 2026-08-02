export function resizePipeline(pipeline, renderer, size) {
  pipeline.composer.setPixelRatio(renderer.getPixelRatio());
  pipeline.composer.setSize(size.width, size.height);
}

export function disposePipeline(pipeline) {
  pipeline.gtaoVisibilityController?.dispose();
  pipeline.ambientOcclusionPass?.dispose();
  pipeline.bloomPass?.dispose();
  pipeline.outputPass?.dispose();
  pipeline.composer.dispose();
}
