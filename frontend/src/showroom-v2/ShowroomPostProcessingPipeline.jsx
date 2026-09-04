import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { HalfFloatType, Vector2, WebGLRenderTarget } from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {
  disposePipeline,
  resizePipeline,
} from "./postProcessingLifecycle";
import { createGtaoVisibilityController } from "./postProcessingVisibility";
import { resolveComposerSamples } from "./showroomPostProcessingPolicy";

export function ShowroomPostProcessingPipeline({
  onFailure,
  onPrepared,
  settings,
}) {
  const { camera, gl, invalidate, scene, size } = useThree();
  const { height, width } = size;
  const pipelineRef = useRef(null);

  useEffect(() => {
    let pipeline = null;
    try {
      pipeline = createPipeline({
        camera,
        gl,
        scene,
        settings,
        size: { height, width },
      });
      pipelineRef.current = pipeline;
      // Allocate render targets and compile the pass while the loading gate is
      // still visible, rather than making the first visitor interaction pay it.
      pipeline.composer.render(0);
      onPrepared?.();
      invalidate();
    } catch {
      onFailure?.();
    }
    return () => {
      pipelineRef.current = null;
      if (pipeline) disposePipeline(pipeline);
    };
  }, [
    camera,
    gl,
    invalidate,
    scene,
    settings,
    height,
    onFailure,
    onPrepared,
    width,
  ]);

  useEffect(() => {
    const previousAutoReset = gl.info.autoReset;
    setRendererInfoAutoReset(gl, false);
    return () => {
      setRendererInfoAutoReset(gl, previousAutoReset);
      gl.info.reset();
    };
  }, [gl]);

  useEffect(() => {
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    resizePipeline(pipeline, gl, { height, width });
    invalidate();
  }, [gl, height, invalidate, width]);

  // Priority 1 owns the final render. Demand-loop editor frames still render
  // only after invalidation; the public viewer keeps continuous rendering.
  useFrame((_, delta) => {
    gl.info.reset();
    const pipeline = pipelineRef.current;
    if (pipeline) pipeline.composer.render(delta);
    else gl.render(scene, camera);
  }, 1);

  return null;
}

function createPipeline({
  camera,
  gl,
  scene,
  settings,
  size,
}) {
  const renderTarget = new WebGLRenderTarget(size.width, size.height, {
    type: HalfFloatType,
    samples: resolveComposerSamples(settings.composerSamples, gl.capabilities.maxSamples),
  });
  renderTarget.texture.name = "ShowroomPostProcessing.rt1";
  const composer = new EffectComposer(gl, renderTarget);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  let ambientOcclusionPass = null;
  let gtaoVisibilityController = null;
  if (settings.ambientOcclusion.enabled) {
    ambientOcclusionPass = new GTAOPass(scene, camera, size.width, size.height);
    ambientOcclusionPass.blendIntensity = settings.ambientOcclusion.intensity;
    ambientOcclusionPass.updateGtaoMaterial({
      radius: 0.22,
      samples: settings.ambientOcclusion.samples,
      screenSpaceRadius: true,
    });
    ambientOcclusionPass.updatePdMaterial({
      radius: 3,
      rings: 2,
      samples: Math.min(16, settings.ambientOcclusion.samples),
    });
    const renderGtao = ambientOcclusionPass.render.bind(ambientOcclusionPass);
    gtaoVisibilityController = createGtaoVisibilityController(scene);
    ambientOcclusionPass.render = (...args) => gtaoVisibilityController.render(() => renderGtao(...args));
    composer.addPass(ambientOcclusionPass);
  }

  let bloomPass = null;
  if (settings.bloom.enabled) {
    bloomPass = new UnrealBloomPass(
      new Vector2(size.width, size.height),
      settings.bloom.strength,
      settings.bloom.radius,
      settings.bloom.threshold,
    );
    composer.addPass(bloomPass);
  }

  const outputPass = new OutputPass();
  composer.addPass(outputPass);
  const pipeline = {
    ambientOcclusionPass,
    bloomPass,
    composer,
    gtaoVisibilityController,
    outputPass,
  };
  resizePipeline(pipeline, gl, size);
  return pipeline;
}

function setRendererInfoAutoReset(renderer, value) {
  renderer.info.autoReset = value;
}
