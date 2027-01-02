'use client';
import { openHome } from './home-transition';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { INNER_RADIUS, RED_ENTRY, RED_TRAVEL, redDistance } from './red-ride';
import { openingSwipe } from './opening-swipe';
import { FullscreenControl } from './FullscreenControl';
import { createSoundtrack, TRACK_BPM } from './soundtrack';
import { VerticalQua, CrystalEgg, type FlightHandler, type FlightCommand } from './FlightControls';
import { closePassRadius, createCruise, ENTRY_AZIMUTH, spherePassRadius } from './cruise';
import { amethystShader, centers } from './amethyst';
import { createDisplay } from './display';
import { createGravityTable, gravityShader } from './gravity';
import { accretionShader, createAccretionNoise } from './accretion-disk';
import { COSMIC_ZOOM_GAIN, PINCH_MIN_DISTANCE, pinchZoomTarget } from './cosmic-navigation';
import {
  createPortalGuidance, advancePortalGuidance, softenPortalTurn,
  PORTAL_LOOK_RATE, PORTAL_PITCH_RATE, PORTAL_FORWARD_LOG_RATE,
} from './portal-guidance';
import {
  ASCENSION_DURATION, ASCENSION_START, GUIDE_DIALOGUE,
  cloudRealmShader, createCosmicGuide,
  type GuideChoice, type GuideStage,
} from './cosmic-guide';

const COSMIC_ENTRY_RADIUS = 10.6;
// Seven finite octahedral generations, each separated by phi^4 in scale.
const MATRIX_SCALE = ((1 + Math.sqrt(5)) / 2) ** 4;
const MATRIX_ZOOM_END = 7.25;
const COSMIC_DETAIL_RADIUS = 38;
const TIDAL_ZOOM_END = 7.4;
const ORIGINAL_QUA_SITE_URL = '/original/index.html';
const MOUSE_DRAG_SENSITIVITY = 0.0042;
const BOX_REALM_NEAR_DISTANCE = 180;
const PORTAL_TRANSITION_SECONDS = 4.05;
const PORTAL_RETURN_SECONDS = 6.0;
const PORTAL_ARRIVAL_KEY = 'qua.portal-arrival';
const tidalDistance = (journey: number) => BOX_REALM_NEAR_DISTANCE * Math.exp(journey);
const BOX_REALM_ENTRY = {
  distance: tidalDistance(TIDAL_ZOOM_END),
  azimuth: 0.643,
  elevation: 0.164,
  boxYaw: 2.212,
  boxPitch: 1.738,
};

const vertexShader = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vUv;
  uniform vec2 uResolution;
  uniform float uCosmicBeat;
  uniform float uCloseDetail;
  uniform float uMist;
  uniform float uCometBeat;
  uniform float uCometSeed;
  uniform float uAltBeat;
  uniform float uRealityMix;
  uniform float uPortalReturning;
  uniform float uAltDistance;
  uniform vec2 uBoxTurn;
  uniform vec3 uCameraPosition;
  uniform vec3 uCameraForward;
  uniform vec3 uCameraRight;
  uniform vec3 uCameraUp;
  uniform float uMotion;
  uniform float uMacroZoom;
  uniform float uAscension;
  uniform float uCloudRealm;
  uniform float uMatrixDepth;
  uniform vec2 uPointerLens;
  uniform float uPointerPull;

  uniform vec2 uEnergy;
  #ifdef RADIAL_GRAVITY
    uniform highp sampler2D uGravity;
  #else
    ${gravityShader}
  #endif
  const float WATER_Y = -80.0;
  const vec3 ALT_SUN_DIRECTION = vec3(-0.3107, 0.2406, -0.9195);

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0)), f.x),
      f.y
    );
  }

  float flow2(vec2 p) {
    return noise2(p) * 0.68 + noise2(p * 2.07 + vec2(11.7, 4.3)) * 0.32;
  }

  float triNoise(vec3 p, vec3 direction) {
    vec3 weights = pow(abs(direction), vec3(4.0));
    weights /= max(dot(weights, vec3(1.0)), 0.0001);
    vec3 samples = vec3(
      noise2(p.yz + vec2(13.1, 7.7)),
      noise2(p.zx + vec2(31.6, 2.4)),
      noise2(p.xy + vec2(5.9, 23.2))
    );
    return dot(samples, weights);
  }

  vec3 outerMicroStarfield(vec3 direction, vec2 lensOffset) {
    vec3 skyDirection = normalize(direction);
    vec2 skyUv = vec2(
      atan(skyDirection.z, skyDirection.x) * 0.159154943 + 0.5,
      skyDirection.y * 0.5 + 0.5
    );
    vec2 grid = skyUv * vec2(1280.0, 560.0);
    vec2 cell = floor(grid);
    vec2 local = fract(grid) - 0.5;
    float seed = hash21(cell + 217.3);
    vec2 offset = vec2(
      hash21(cell + 11.7),
      hash21(cell + 73.1)
    ) - 0.5;
    vec2 delta = local - offset * 0.7;
    float radius = length(delta);
    float presence = step(0.9905, seed);
    float edge = smoothstep(0.32, 1.05, length(lensOffset));
    float pinWidth = mix(0.095, clamp(180.0 / uResolution.y, 0.13, 0.29), edge);
    float pin = (1.0 - smoothstep(0.018, pinWidth, radius)) * presence;
    vec3 tint = mix(
      vec3(0.58, 0.72, 1.0),
      vec3(1.0, 0.8, 0.62),
      seed
    );
    vec3 pinColor = mix(tint, vec3(1.0), 0.28) * pin * 1.28;
    if (presence * edge > 0.0) {
      // The unlensed pin stars stay legible even where bent sky rays stretch.
      float hue = fract(seed * 371.0);
      vec3 rimColor = mix(vec3(0.16, 0.58, 1.0), vec3(0.80, 0.18, 0.65), smoothstep(0.17, 0.55, hue));
      rimColor = mix(rimColor, vec3(1.0, 0.43, 0.12), smoothstep(0.62, 0.94, hue));
      pinColor = mix(pinColor, pin * rimColor * 1.8, edge * 0.86);
      float aura = 1.0 - smoothstep(0.04, 0.39, radius);
      float border = 1.0 - smoothstep(0.39, 0.50, max(abs(local.x), abs(local.y)));
      pinColor += edge * border * aura * aura * rimColor * 1.15;
    }
    return pinColor;
  }

  vec3 starfield(vec3 rd, vec2 screenOffset) {
    vec3 direction = normalize(rd);
    float coarse = triNoise(direction * 2.15, direction);
    vec2 cloudUv = vec2(
      dot(direction, vec3(0.811, 0.324, -0.486)),
      dot(direction, vec3(-0.287, 0.923, 0.254))
    );
    float detail = noise2(cloudUv * 6.3 + vec2(9.2, 17.4));
    float cloudField = coarse * 0.78 + detail * 0.22;
    float cloud = smoothstep(0.48, 0.75, cloudField);
    float wisps = smoothstep(0.56, 0.82, coarse * 0.55 + detail * 0.45);

    vec3 purple = vec3(0.15, 0.025, 0.29);
    vec3 pink = vec3(0.31, 0.035, 0.15);
    vec3 blue = vec3(0.018, 0.105, 0.31);
    vec3 green = vec3(0.018, 0.15, 0.07);
    vec3 coolMist = mix(purple, blue, smoothstep(-0.58, 0.68, direction.y));
    vec3 livingMist = mix(pink, green, smoothstep(-0.54, 0.58, direction.x));
    vec3 nebula = mix(coolMist, livingMist, 0.4 * smoothstep(0.4, 0.76, detail));
    nebula *= cloud * (0.035 + 0.07 * wisps);

    vec2 skyUv = vec2(
      atan(direction.z, direction.x) * 0.159154943 + 0.5,
      direction.y * 0.5 + 0.5
    );
    vec2 grid = skyUv * vec2(720.0, 320.0);
    vec2 cell = floor(grid);
    vec2 local = fract(grid) - 0.5;
    float seed = hash21(cell);
    vec2 offset = vec2(hash21(cell + 4.21), hash21(cell + 19.7)) - 0.5;
    vec2 starDelta = local - offset * 0.72;
    float radius = length(starDelta);
    float normalSeed = step(0.9872, seed);
    float brightSeed = step(0.9959, seed);
    float body = (1.0 - smoothstep(0.035, 0.17, radius)) * normalSeed;
    float edge = smoothstep(0.24, 1.06, length(screenOffset));
    float halo = 1.0 - smoothstep(0.035, 0.33, radius);
    float spikeX = (1.0 - smoothstep(0.012, 0.045, abs(starDelta.y)))
      * (1.0 - smoothstep(0.05, 0.38, abs(starDelta.x)));
    float spikeY = (1.0 - smoothstep(0.012, 0.045, abs(starDelta.x)))
      * (1.0 - smoothstep(0.05, 0.38, abs(starDelta.y)));
    float sparkle = (spikeX + spikeY) * brightSeed;
    float hue = hash21(cell + 9.0);
    vec3 temperature = mix(vec3(0.32, 0.67, 1.0), vec3(0.83, 0.38, 1.0), smoothstep(0.0, 0.53, hue));
    temperature = mix(temperature, vec3(1.0, 0.60, 0.26), smoothstep(0.53, 1.0, hue));
    vec3 coreColor = mix(vec3(1.0), temperature, 0.22 + edge * 0.20);
    coreColor = mix(coreColor, temperature * vec3(0.51, 1.0, 0.85), edge * 0.76);
    vec3 stars = coreColor * body * 5.8 + temperature * (sparkle * 0.68 + halo * normalSeed * 0.52);
    if (edge > 0.001) {
      // Project the radial lens axis onto the sky map. Each displaced channel
      // can cross a cell boundary and still find the same star as the core.
      vec2 radial = normalize(screenOffset * vec2(uResolution.x / uResolution.y, 1.0));
      vec3 axis = uCameraRight * radial.x + uCameraUp * radial.y;
      vec2 gridGradient = vec2(
        114.59156 * (direction.x * axis.z - direction.z * axis.x)
          / max(dot(direction.xz, direction.xz), 0.025),
        160.0 * (axis.y - direction.y * dot(direction, axis))
      );
      vec2 split = gridGradient * (max(0.0046, 5.4 / uResolution.y) * edge);
      float fringeWidth = clamp(215.0 / uResolution.y, 0.18, 0.34);
      for (int channel = 0; channel < 2; channel++) {
        vec2 shiftedGrid = grid + (channel == 0 ? split : -split);
        vec2 shiftedCell = floor(shiftedGrid);
        float shiftedSeed = hash21(shiftedCell);
        if (shiftedSeed > 0.9905) {
          vec2 jitter = vec2(hash21(shiftedCell + 4.21), hash21(shiftedCell + 19.7)) - 0.5;
          float distanceToPin = length(fract(shiftedGrid) - 0.5 - jitter * 0.72);
          float fringe = 1.0 - smoothstep(0.015, fringeWidth, distanceToPin);
          vec3 tint = channel == 0 ? vec3(1.0, 0.16, 0.07) : vec3(0.10, 0.49, 1.0);
          stars += tint * fringe * edge * mix(0.65, 1.45, step(0.9959, shiftedSeed));
        }
      }
    }
    return vec3(0.00072, 0.00058, 0.00105)
      + nebula
      + stars;
  }

  vec3 crystallineCometTrail(
    vec2 lensedSkyPosition,
    float eventCycle,
    float eventPhase,
    float cometIndex,
    float baseAngle
  ) {
    float launchVisibility = smoothstep(0.0, 0.028, eventPhase)
      * (1.0 - smoothstep(0.84, 0.9, eventPhase));
    if (launchVisibility <= 0.001) return vec3(0.0);

    float angleSeed = hash21(vec2(
        eventCycle * 1.91 + cometIndex * 31.73 + 7.4,
        13.1 + cometIndex * 17.37
      ));
    float travelAngle = angleSeed * 6.28318530718;
    vec2 travelDirection = vec2(cos(travelAngle), sin(travelAngle));
    vec2 sideDirection = vec2(-travelDirection.y, travelDirection.x);

    float laneSeed = hash21(vec2(
      eventCycle + cometIndex * 19.73 + 53.0,
      29.1 + cometIndex * 11.7
    ));
    float laneBits = floor(laneSeed * 65535.0);
    float lanePositionSeed = floor(laneBits / 256.0) / 255.0;
    float sizeSeed = mod(laneBits, 256.0) / 255.0;
    float laneOffset = mix(-0.95, 0.95, lanePositionSeed);
    float speedSeed = hash21(vec2(
      eventCycle * 0.83 + cometIndex * 43.17 + 101.0,
      61.0 + cometIndex * 7.9
    ));
    float lookBits = floor(speedSeed * 65535.0);
    float paletteIndex = floor(mod(lookBits, 256.0) * (5.0 / 256.0));
    float speedRandom = floor(lookBits / 256.0) / 255.0;
    float speedScale = mix(0.9, 1.1, speedRandom) * 0.92;
    float sizeScale = mix(0.45, 1.3, sizeSeed);
    // Shuffle one needle, one crystal shard, and one fork-tailed comet per round.
    float styleRandom = baseAngle * 0.15915494309;
    float styleOrder = mix(cometIndex, 2.0 - cometIndex, step(0.5, fract(styleRandom * 3.0)));
    float style = mod(floor(styleRandom * 3.0) + styleOrder, 3.0);
    float needle = 1.0 - step(0.5, style);
    float diamond = step(0.5, style) * (1.0 - step(1.5, style));
    float twinTail = step(1.5, style);
    float lengthScale = needle * 1.45 + diamond * 0.9 + twinTail * 1.12;
    float widthScale = needle * 0.46 + diamond * 1.1 + twinTail * 1.18;
    float progress = smoothstep(
      0.025,
      0.8,
      eventPhase * speedScale
    );

    vec2 headPosition = travelDirection * mix(-1.72, 1.72, progress)
      + sideDirection * laneOffset;
    vec2 relativePosition = lensedSkyPosition - headPosition;
    float along = dot(relativePosition, travelDirection) / (sizeScale * lengthScale);
    float across = dot(relativePosition, sideDirection) / (sizeScale * widthScale);
    if (along < -1.18 || along > 0.22 || abs(across) > 0.24) {
      return vec3(0.0);
    }

    float behind = clamp(-along / 0.94, 0.0, 1.0);
    float tailGate = smoothstep(-1.08, -0.84, along)
      * (1.0 - smoothstep(-0.018, 0.055, along));
    float tailDecay = exp(-behind * 1.85);
    float tailWidth = mix(0.009, 0.03, behind);
    float prismSeparation = tailWidth * 0.6 + twinTail * behind * 0.075;
    float facets = 0.52 + 0.48 * pow(
      0.5 + 0.5 * cos(
        (-along) * mix(86.0, 108.0, sizeSeed)
        + eventCycle * 2.41
        + cometIndex * 1.73
      ),
      10.0
    );

    float whiteCore = exp(-pow(
      across / max(tailWidth * 0.42, 0.002),
      2.0
    )) * tailGate * tailDecay * facets;
    float bluePrism = exp(-pow(
      (across - prismSeparation)
        / max(tailWidth * 0.33, 0.002),
      2.0
    )) * tailGate * tailDecay;
    float pinkPrism = exp(-pow(
      (across + prismSeparation)
        / max(tailWidth * 0.36, 0.002),
      2.0
    )) * tailGate * tailDecay;

    float shardDistance = abs(
      abs(across) - clamp(-along, 0.0, 0.3) * mix(0.13, 0.21, sizeSeed)
    );
    float sideShards = exp(-pow(shardDistance / 0.008, 2.0))
      * smoothstep(-0.31, -0.1, along)
      * (1.0 - smoothstep(-0.1, -0.025, along));
    float diamondMetric = abs(along) * 0.82
      + abs(across) * 1.24;
    float headMetricSquared = needle * (along * along * 0.2 + across * across * 3.8)
      + diamond * diamondMetric * diamondMetric
      + twinTail * (along * along * 0.95 + across * across * 1.15);
    float crystalHead = exp(-headMetricSquared / 0.002116);
    float headHalo = exp(
      -(along * along + across * across) / 0.012
    );

    vec3 primaryTint = vec3(0.08, 0.8, 1.55);
    if (paletteIndex > 0.5) primaryTint = vec3(0.65, 0.12, 1.6);
    if (paletteIndex > 1.5) primaryTint = vec3(1.5, 0.08, 0.65);
    if (paletteIndex > 2.5) primaryTint = vec3(0.16, 1.25, 0.75);
    if (paletteIndex > 3.5) primaryTint = vec3(1.5, 0.8, 0.22);
    vec3 secondaryTint = mix(primaryTint, primaryTint.zxy, 0.3);
    vec3 coreTint = mix(primaryTint, vec3(1.4), 0.48);
    vec3 headTint = mix(primaryTint, vec3(1.5), 0.35);
    float coreWeight = needle * 1.9 + diamond * 1.25 + twinTail * 0.18;
    float prismWeight = needle * 0.3 + diamond * 0.8 + twinTail * 1.15;
    float shardWeight = needle * 0.08 + diamond * 1.05 + twinTail * 0.28;
    vec3 emission = coreTint * whiteCore * coreWeight;
    emission += primaryTint * bluePrism * prismWeight;
    emission += secondaryTint * pinkPrism * prismWeight;
    emission += secondaryTint * sideShards * shardWeight;
    emission += headTint * crystalHead * 2.6;
    emission += primaryTint * headHalo * 0.42;
    return emission * launchVisibility;
  }

  vec3 crystallineComet(vec3 lensedDirection, float beat) {
    // Eighteen beats = eight seconds at 135 BPM; randomized sixteenth-note launches.
    float eventCycle = floor(beat / 18.0) + uCometSeed;
    float beatInRound = mod(beat, 18.0);
    float phasePerBeat = 0.11111111111;
    if (uMotion <= 0.001) return vec3(0.0);

    float forwardProjection = dot(lensedDirection, uCameraForward);
    float frontVisibility = smoothstep(0.03, 0.16, forwardProjection);
    if (frontVisibility <= 0.001) return vec3(0.0);

    float safeForward = max(forwardProjection, 0.035);
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 lensedSkyPosition = vec2(
      1.62 * dot(lensedDirection, uCameraRight)
        / (safeForward * max(aspect, 0.1)),
      1.62 * dot(lensedDirection, uCameraUp)
        / safeForward
    );
    float roundSeed = hash21(vec2(
      eventCycle + 17.0,
      eventCycle * 0.731 + 3.7
    ));
    float baseAngle = roundSeed * 6.28318530718;
    float rhythmBits = floor(roundSeed * 65535.0);
    float firstLaunchBeat = 0.25 * mod(rhythmBits, 5.0);
    float secondLaunchBeat = firstLaunchBeat + 0.5
      + 0.25 * mod(floor(rhythmBits / 8.0), 13.0);
    float thirdLaunchBeat = secondLaunchBeat + 0.75
      + 0.25 * mod(floor(rhythmBits / 128.0), 14.0);

    vec3 emission = crystallineCometTrail(
      lensedSkyPosition,
      eventCycle,
      (beatInRound - firstLaunchBeat) * phasePerBeat,
      0.0,
      baseAngle
    );
    emission += crystallineCometTrail(
      lensedSkyPosition,
      eventCycle,
      (beatInRound - secondLaunchBeat) * phasePerBeat,
      1.0,
      baseAngle
    );
    emission += crystallineCometTrail(
      lensedSkyPosition,
      eventCycle,
      (beatInRound - thirdLaunchBeat) * phasePerBeat,
      2.0,
      baseAngle
    );
    return emission * uMotion * frontVisibility;
  }

  float pointRayDistanceSquared(vec3 ro, vec3 rayDirection, vec3 point) {
    float rayT = max(dot(point - ro, rayDirection), 0.0);
    vec3 offset = ro + rayDirection * rayT - point;
    return dot(offset, offset);
  }

  vec3 energyNodes(vec3 ro, vec3 rayDirection, float beat) {
    float phase = beat * 6.28318530718;
    vec3 whiteA = vec3(-0.255,  0.255, 0.0);
    vec3 whiteB = vec3( 0.255,  0.255, 0.0);
    vec3 whiteC = vec3(-0.255, -0.255, 0.0);
    vec3 whiteD = vec3( 0.255, -0.255, 0.0);
    vec3 pinkA = vec3( 0.43,  0.0, 0.025);
    vec3 pinkB = vec3( 0.0,  0.43, 0.025);
    vec3 pinkC = vec3(-0.43,  0.0, 0.025);
    vec3 pinkD = vec3( 0.0, -0.43, 0.025);

    vec4 whiteDistances = vec4(
      pointRayDistanceSquared(ro, rayDirection, whiteA),
      pointRayDistanceSquared(ro, rayDirection, whiteB),
      pointRayDistanceSquared(ro, rayDirection, whiteC),
      pointRayDistanceSquared(ro, rayDirection, whiteD)
    );
    vec4 pinkDistances = vec4(
      pointRayDistanceSquared(ro, rayDirection, pinkA),
      pointRayDistanceSquared(ro, rayDirection, pinkB),
      pointRayDistanceSquared(ro, rayDirection, pinkC),
      pointRayDistanceSquared(ro, rayDirection, pinkD)
    );

    float pulseA = 0.7 + 0.3 * pow(0.5 + 0.5 * sin(phase), 10.0);
    float pulseB = 0.7 + 0.3 * pow(0.5 + 0.5 * sin(phase + 1.5707963), 10.0);
    float pulseC = 0.7 + 0.3 * pow(0.5 + 0.5 * sin(phase + 3.1415926), 10.0);
    float pulseD = 0.7 + 0.3 * pow(0.5 + 0.5 * sin(phase + 4.7123890), 10.0);
    vec4 whitePulses = vec4(pulseA, pulseB, pulseC, pulseD);
    vec4 pinkPulses = vec4(pulseB, pulseC, pulseD, pulseA);
    float whiteGlisten = dot(
      exp(-whiteDistances / (0.045 * 0.045)),
      whitePulses
    ) * 0.62;
    float whiteAura = dot(
      exp(-whiteDistances / (0.115 * 0.115)),
      whitePulses
    ) * 0.065;
    float pinkGlow = dot(
      exp(-pinkDistances / (0.047 * 0.047)),
      pinkPulses
    ) * 0.72;
    float pinkAura = dot(
      exp(-pinkDistances / (0.135 * 0.135)),
      pinkPulses
    ) * 0.105;

    vec3 whiteLight = vec3(0.9, 0.98, 1.35) * whiteGlisten
      + vec3(0.18, 0.48, 1.1) * whiteAura;
    vec3 pinkLight = vec3(1.72, 0.018, 0.58) * pinkGlow
      + vec3(1.05, 0.025, 0.43) * pinkAura;
    return whiteLight + pinkLight;
  }

  vec3 quasarJets(vec3 ro, vec3 rayDirection, float time) {
    vec3 axis = vec3(0.0, 1.0, 0.0);
    float axisDot = dot(rayDirection, axis);
    float rayProjection = dot(rayDirection, ro);
    float axisProjection = dot(axis, ro);
    float denominator = max(1.0 - axisDot * axisDot, 0.0025);
    float rayT = (axisDot * axisProjection - rayProjection) / denominator;
    float axisY = (axisProjection - axisDot * rayProjection) / denominator;

    if (rayT <= 0.0) return vec3(0.0);

    vec3 closestPoint = ro + rayDirection * rayT;
    vec3 radialVector = closestPoint - axis * axisY;
    float radial = length(radialVector);
    float height = abs(axisY);
    float direction = axisY < 0.0 ? -1.0 : 1.0;
    float extent = smoothstep(0.68, 1.05, height)
      * (1.0 - smoothstep(28.0, 40.0, height));
    float width = mix(0.1, 0.54, smoothstep(0.75, 12.0, height));
    if (extent < 0.0001 || radial > max(1.15, width * 9.0)) return vec3(0.0);
    float angle = atan(radialVector.z, radialVector.x);

    float primaryFlowPhase = direction * height * 4.2 - time * 1.85;
    float primaryHelixPhase = angle * 3.0 + primaryFlowPhase;
    float helix = 0.5 + 0.5 * sin(primaryHelixPhase);
    float counterHelix = 0.5 + 0.5 * sin(angle * -2.0 + direction * height * 3.1 + time * 1.35);
    float chargePulse = 0.76 + 0.24 * sin(height * 5.6 - time * 6.28318530718);
    float laserWidth = 0.022 + height * 0.005;
    float laser = exp(-pow(radial / laserWidth, 2.0));
    float tunnel = exp(-pow((radial - width * 0.72) / (width * 0.24 + 0.012), 2.0));
    float mist = exp(-radial / (width * 1.65 + 0.025));
    // A camera-visible double helix derived from the outer jet phase. The
    // projection keeps its over-under roll legible instead of losing a strand
    // whenever it moves into depth behind the white center laser.
    float coreRollAngle = (1.5707963268 - primaryFlowPhase) / 3.0;
    vec2 coreUnit = vec2(cos(coreRollAngle), sin(coreRollAngle));
    float coreHelixRadius = laserWidth * 2.25;
    vec2 coreHelixOffset = coreUnit * coreHelixRadius;
    float cameraPlaneLength = length(rayDirection.xz);
    vec2 viewTowardCamera = cameraPlaneLength > 0.001
      ? -rayDirection.xz / cameraPlaneLength
      : vec2(0.0, 1.0);
    vec2 viewSide = vec2(-viewTowardCamera.y, viewTowardCamera.x);
    float coreScreenPosition = dot(radialVector.xz, viewSide);
    float strandScreenOffset = dot(coreHelixOffset, viewSide);
    float coreStrandWidth = laserWidth * 0.32 + 0.002;
    float coreGlowWidth = laserWidth * 0.72 + 0.004;
    float coreDistanceA = abs(coreScreenPosition - strandScreenOffset);
    float coreDistanceB = abs(coreScreenPosition + strandScreenOffset);
    float coreBarrelA = exp(-pow(coreDistanceA / coreStrandWidth, 2.0));
    float coreBarrelB = exp(-pow(coreDistanceB / coreStrandWidth, 2.0));
    float coreGlowA = exp(-pow(coreDistanceA / coreGlowWidth, 2.0));
    float coreGlowB = exp(-pow(coreDistanceB / coreGlowWidth, 2.0));
    float depthCue = dot(coreUnit, viewTowardCamera);
    float coreFrontA = 0.68 + 0.32 * (0.5 + 0.5 * depthCue);
    float coreFrontB = 0.68 + 0.32 * (0.5 - 0.5 * depthCue);
    float coreCrossing = pow(
      max(1.0 - abs(dot(coreUnit, viewSide)), 0.0),
      10.0
    );

    vec3 cyan = vec3(0.08, 0.52, 1.2);
    vec3 violet = vec3(0.4, 0.018, 1.38);
    vec3 deepAmethyst = vec3(0.28, 0.008, 1.95);
    vec3 electricViolet = vec3(0.64, 0.045, 2.4);
    vec3 hotPink = vec3(1.58, 0.018, 0.52);
    vec3 rose = vec3(1.22, 0.07, 0.29);
    vec3 sheathColor = mix(hotPink, violet, 0.12 + helix * 0.14);
    sheathColor = mix(sheathColor, cyan, counterHelix * 0.08);
    vec3 emission = vec3(1.0, 0.74, 0.95) * laser * 1.8;
    emission += sheathColor * tunnel * (0.5 + helix * 0.9) * chargePulse;
    emission += mix(rose, hotPink, helix) * mist * (0.1 + counterHelix * 0.12);
    emission += hotPink * tunnel * (0.18 + helix * 0.34);
    float purpleRibbon = tunnel * (0.09 + counterHelix * 0.24)
      * (0.72 + chargePulse * 0.28);
    emission += violet * purpleRibbon;
    vec3 crystalPurple = vec3(0.96, 0.035, 2.2);
    vec3 coreColorA = mix(
      deepAmethyst,
      electricViolet,
      0.56 + coreFrontA * 0.2
    );
    vec3 coreColorB = mix(
      electricViolet,
      crystalPurple,
      0.38 + coreFrontB * 0.22
    );
    float coreEnergy = 3.0 + chargePulse * 0.8;
    emission += coreColorA * coreBarrelA * coreEnergy * coreFrontA;
    emission += coreColorB * coreBarrelB * coreEnergy * coreFrontB;
    emission += deepAmethyst
      * (coreGlowA * coreFrontA + coreGlowB * coreFrontB)
      * 0.36;
    emission += electricViolet
      * (coreGlowA + coreGlowB)
      * coreCrossing
      * 0.22;
    // Signed height carries one wave down both halves of the jet. Keep
    // the central gap, surrounding pink helix and disk occlusion intact.
    float ringFade = uMist * uCloseDetail;
    if (ringFade > 0.0 && radial < 4.0 * laserWidth) {
      // Lengthen the wave away from the gap so perspective doesn't
      // compress the receding lower jet into a dotted line.
      float travel = 7.0 * atan(axisY * 0.66) + time * 1.85;
      float emerald = smoothstep(-0.76, 0.76, sin(travel));
      vec3 stream = mix(vec3(0.025, 0.38, 3.15), vec3(0.015, 2.85, 0.62), emerald);
      float distanceFromAxis = radial / laserWidth;
      float halo = exp(-0.48 * distanceFromAxis * distanceFromAxis);
      float crest = smoothstep(0.56, 1.0, cos(travel));
      // Make space in the white laser for saturated color at the peak.
      emission *= 1.0 - ringFade * (1.0 - smoothstep(0.48, 1.95, distanceFromAxis));
      emission += ringFade * (stream * (0.92 * laser + 0.54 * halo)
        + vec3(0.40, 1.15, 1.25) * crest * laser * laser);
    }
    return emission * extent;
  }

  ${accretionShader}

  vec3 rotateY(vec3 point, float angle) {
    float sine = sin(angle);
    float cosine = cos(angle);
    return vec3(
      cosine * point.x - sine * point.z,
      point.y,
      sine * point.x + cosine * point.z
    );
  }

  vec3 rotateX(vec3 point, float angle) {
    float sine = sin(angle);
    float cosine = cos(angle);
    return vec3(
      point.x,
      cosine * point.y - sine * point.z,
      sine * point.y + cosine * point.z
    );
  }

  bool boxShellHit(
    vec3 ro,
    vec3 rayDirection,
    vec3 halfSize,
    vec2 rotation,
    out float hitDistance,
    out vec3 localPoint,
    out vec3 localNormal,
    out vec2 panelUv,
    out float edgeDistance
  ) {
    vec3 localOrigin = rotateX(rotateY(ro, -rotation.x), -rotation.y);
    vec3 localRay = rotateX(rotateY(rayDirection, -rotation.x), -rotation.y);
    vec3 directionSign = mix(vec3(-1.0), vec3(1.0), step(vec3(0.0), localRay));
    vec3 inverseRay = directionSign / max(abs(localRay), vec3(0.00001));
    vec3 firstDistances = (-halfSize - localOrigin) * inverseRay;
    vec3 secondDistances = (halfSize - localOrigin) * inverseRay;
    vec3 nearDistances = min(firstDistances, secondDistances);
    vec3 farDistances = max(firstDistances, secondDistances);
    float nearDistance = max(nearDistances.x, max(nearDistances.y, nearDistances.z));
    float farDistance = min(farDistances.x, min(farDistances.y, farDistances.z));

    hitDistance = 1000000.0;
    localPoint = vec3(0.0);
    localNormal = vec3(0.0, 1.0, 0.0);
    panelUv = vec2(0.0);
    edgeDistance = 0.0;
    if (farDistance <= 0.002 || nearDistance > farDistance) return false;

    hitDistance = nearDistance > 0.002 ? nearDistance : farDistance;
    localPoint = localOrigin + localRay * hitDistance;
    vec3 faceWeight = abs(localPoint) / halfSize;
    if (faceWeight.x >= faceWeight.y && faceWeight.x >= faceWeight.z) {
      float faceSign = localPoint.x < 0.0 ? -1.0 : 1.0;
      localNormal = vec3(faceSign, 0.0, 0.0);
      panelUv = localPoint.yz;
      edgeDistance = min(halfSize.y - abs(localPoint.y), halfSize.z - abs(localPoint.z));
    } else if (faceWeight.y >= faceWeight.z) {
      float faceSign = localPoint.y < 0.0 ? -1.0 : 1.0;
      localNormal = vec3(0.0, faceSign, 0.0);
      panelUv = localPoint.xz;
      edgeDistance = min(halfSize.x - abs(localPoint.x), halfSize.z - abs(localPoint.z));
    } else {
      float faceSign = localPoint.z < 0.0 ? -1.0 : 1.0;
      localNormal = vec3(0.0, 0.0, faceSign);
      panelUv = localPoint.xy;
      edgeDistance = min(halfSize.x - abs(localPoint.x), halfSize.y - abs(localPoint.y));
    }
    return true;
  }

  vec3 boxNormalToWorld(vec3 localNormal, vec2 rotation) {
    return rotateY(rotateX(localNormal, rotation.y), rotation.x);
  }

  float boxPanelLines(vec2 uv, float frequency) {
    vec2 cell = fract(uv * frequency + vec2(0.19, 0.37));
    vec2 edge = min(cell, 1.0 - cell);
    return 1.0 - smoothstep(0.012, 0.052, min(edge.x, edge.y));
  }

  vec3 alternateSky(vec3 direction) {
    vec3 skyDirection = normalize(direction);
    float height = smoothstep(-0.18, 0.72, skyDirection.y);
    float horizon = pow(max(1.0 - abs(skyDirection.y), 0.0), 7.0);
    vec3 sky = mix(vec3(0.018, 0.008, 0.035), vec3(0.46, 0.34, 0.56), height);
    sky += vec3(0.42, 0.075, 0.24) * horizon;

    float sunAlignment = max(dot(skyDirection, ALT_SUN_DIRECTION), 0.0);
    float sunDisk = smoothstep(0.99845, 0.99958, sunAlignment);
    float sunCore = smoothstep(0.99964, 0.99994, sunAlignment);
    float sunCorona = pow(sunAlignment, 34.0);
    float sunBloom = pow(sunAlignment, 7.0);
    sky += vec3(1.28, 0.55, 0.16) * sunDisk * 1.25;
    sky += vec3(1.0, 0.91, 0.72) * sunCore * 1.6;
    sky += vec3(0.92, 0.19, 0.055) * sunCorona * 0.42;
    sky += vec3(0.35, 0.045, 0.12) * sunBloom * 0.12;
    return sky;
  }

  bool waterHit(
    vec3 ro,
    vec3 rayDirection,
    out float hitDistance,
    out vec3 waterColor
  ) {
    hitDistance = 1000000.0;
    waterColor = vec3(0.0);
    if (abs(rayDirection.y) < 0.0004) return false;

    float distance = (WATER_Y - ro.y) / rayDirection.y;
    if (distance <= 0.002) return false;

    hitDistance = distance;
    vec3 waterPoint = ro + rayDirection * distance;
    float phase = uAltBeat * 6.28318530718;
    // Four coherent wind-driven waves, with distant ripples filtered away.
    vec2 kA = vec2(0.045, 0.014);
    vec2 kB = vec2(0.074, 0.035);
    vec2 kC = vec2(0.136, -0.018);
    vec2 kD = vec2(0.247, 0.085);
    float waveA = dot(waterPoint.xz, kA) + phase * 0.10;
    float waveB = dot(waterPoint.xz, kB) + phase * 0.15;
    float waveC = dot(waterPoint.xz, kC) + phase * 0.23;
    float waveD = dot(waterPoint.xz, kD) + phase * 0.34;
    float swellFade = 1.0 - smoothstep(400.0, 1800.0, distance);
    float detailFade = 1.0 - smoothstep(120.0, 550.0, distance);
    vec2 swell = 3.0 * kA * cos(waveA) + 1.45 * kB * cos(waveB);
    vec2 ripples = 0.42 * kC * cos(waveC) + 0.16 * kD * cos(waveD);
    vec2 slope = swell * swellFade + ripples * detailFade;
    vec3 waterNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
    if (ro.y < WATER_Y) waterNormal = -waterNormal;

    float facing = max(dot(waterNormal, -rayDirection), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    vec3 reflectedSky = alternateSky(reflect(rayDirection, waterNormal));
    float reflectedLuma = dot(reflectedSky, vec3(0.2126, 0.7152, 0.0722));
    reflectedSky = mix(vec3(reflectedLuma), reflectedSky, 0.82);
    vec3 deepWater = ro.y < WATER_Y
      ? vec3(0.002, 0.012, 0.018)
      : vec3(0.004, 0.024, 0.031);
    waterColor = mix(deepWater, reflectedSky, fresnel);

    vec3 viewDirection = -rayDirection;
    vec3 reflectedSun = reflect(-ALT_SUN_DIRECTION, waterNormal);
    float sunMirror = max(dot(viewDirection, reflectedSun), 0.0);
    float sunSpark = pow(sunMirror, mix(70.0, 145.0, detailFade)) * 0.45;
    float sunFacing = max(dot(waterNormal, ALT_SUN_DIRECTION), 0.0);
    float aboveWater = step(WATER_Y + 0.001, ro.y);
    waterColor += vec3(1.0, 0.30, 0.63) * sunSpark * sunFacing * aboveWater * 1.35;
    float fog = (1.0 - exp(-distance * 0.0018)) * 0.22;
    waterColor = mix(waterColor, vec3(0.12, 0.075, 0.13), fog);
    return true;
  }

  vec4 alternateBeam(vec3 ro, vec3 rayDirection, float beat, out float beamDistance) {
    beamDistance = 1000000.0;
    vec3 axis = vec3(0.0, 1.0, 0.0);
    float axisDot = dot(rayDirection, axis);
    float rayProjection = dot(rayDirection, ro);
    float axisProjection = ro.y;
    float denominator = max(1.0 - axisDot * axisDot, 0.0025);
    float rayT = (axisDot * axisProjection - rayProjection) / denominator;
    if (rayT <= 0.0) return vec4(0.0);
    beamDistance = rayT;

    float axisY = (axisProjection - axisDot * rayProjection) / denominator;
    vec3 closestPoint = ro + rayDirection * rayT;
    vec3 radialVector = closestPoint - axis * axisY;
    float radial = length(radialVector);
    float height = abs(axisY);
    float direction = axisY < 0.0 ? -1.0 : 1.0;
    float extent = smoothstep(1.14, 1.48, height) * (1.0 - smoothstep(19.0, 25.0, height));
    float sideVisibility = smoothstep(0.006, 0.045, denominator);
    float width = 0.075 + max(height - 1.14, 0.0) * 0.032;
    float normalizedRadius = radial / max(width, 0.001);
    float radiusSquared = normalizedRadius * normalizedRadius;
    float core = exp2(-6.0 * radiusSquared);
    float sheathOffset = normalizedRadius - 0.72;
    float sheath = exp2(-12.0 * sheathOffset * sheathOffset);
    float mist = exp2(-1.4 * radiusSquared);
    float angle = atan(radialVector.z, radialVector.x);
    float phase = beat * 6.28318530718;
    float helix = 0.5 + 0.5 * sin(angle * 2.0 + direction * height * 3.5 - phase * 0.72);
    float purpleHelix = 0.5 + 0.5 * sin(
      angle * -2.4 + direction * height * 2.8 + phase * 0.54
    );
    float pulse = 0.88 + 0.12 * sin(phase - height * 2.15);
    float opacity = extent * sideVisibility * pulse
      * (core * 0.09 + sheath * (0.22 + helix * 0.18) + mist * 0.055);
    opacity = clamp(opacity, 0.0, 0.52);

    vec3 hotPink = vec3(1.5, 0.015, 0.48);
    vec3 orchid = vec3(0.66, 0.028, 1.16);
    vec3 electricPurple = vec3(0.38, 0.012, 1.42);
    vec3 beamColor = mix(hotPink, orchid, 0.1 + helix * 0.16);
    vec3 emission = beamColor * opacity * 2.0;
    float purpleRibbon = extent * sideVisibility * pulse * sheath
      * (0.09 + purpleHelix * 0.21);
    emission += electricPurple * purpleRibbon;
    emission += vec3(1.0, 0.32, 0.72) * core * extent * sideVisibility * 0.13;
    return vec4(emission, opacity * 0.82);
  }

  const float TIDAL_SEA = -1.53846;

  // Beyond the familiar chamber: a finite tidal cathedral, assembled from
  // seventeen analytic glass frames rather than additional ray-marched rooms.
  vec3 tidalFrame(
    vec3 origin, vec3 ray, vec3 center, float size, vec2 turn,
    float phase, float limit, bool reflection, float sceneScale
  ) {
    vec3 point, normal;
    vec2 uv;
    float distance, edge;
    vec3 emission = vec3(0.0);
    vec3 traceOrigin = origin - center;
    float traveled = 0.0;
    for (int face = 0; face < 2; face++) {
      bool hit = boxShellHit(traceOrigin, ray, vec3(size), turn,
        distance, point, normal, uv, edge);
      if (!hit) break;
      float totalDistance = traveled + distance;
      vec3 worldPoint = origin + ray * totalDistance;
      // The sea clips submerged frame segments; its mirror uses the same test.
      if (totalDistance < limit && worldPoint.y * sceneScale >= TIDAL_SEA) {
        float edgeWidth = max(size * 0.011, totalDistance / max(uResolution.y, 1.0) * 1.5);
        float line = exp2(-2.4 * pow(edge / edgeWidth, 2.0));
        float halo = exp2(-1.2 * edge / max(size * 0.075, edgeWidth));
        vec3 worldNormal = boxNormalToWorld(normal, turn);
        float fresnel = pow(1.0 - abs(dot(ray, worldNormal)), 3.0);
        float carving = boxPanelLines(uv / size, 2.2);
        float resolution = 1.0 - smoothstep(0.1, 0.45, length(fwidth(uv / size)));
        float pulse = 0.9 + 0.1 * sin(uAltBeat * 0.25 + phase);
        vec3 copper = mix(vec3(1.24, 0.13, 0.022), vec3(0.72, 0.018, 0.15),
          0.5 + 0.5 * sin(phase * 0.7));
        vec3 violet = vec3(0.29, 0.12, 0.49);
        emission += (copper * (line * 0.88 + halo * 0.14)
          + violet * fresnel * 0.025
          + copper * carving * resolution * 0.014) * pulse
          * (face == 0 ? 1.0 : 0.48);
      }
      float stepForward = distance + size * 0.0001;
      traceOrigin += ray * stepForward;
      traveled += stepForward;
    }
    return emission * (reflection ? 0.7 : 1.0);
  }

  vec3 tidalArchitecture(vec3 origin, vec3 ray, float journey, float limit, bool reflection) {
    const float PHI = 1.61803398875;
    float gathering = smoothstep(6.4, 7.4, journey);
    float scale = mix(1.0, 0.035, gathering * gathering);
    vec3 emission = vec3(0.0);
    vec2 chamberTurn = uBoxTurn;
    // The original two opposing cubes remain at the center of the journey.
    emission += tidalFrame(origin / scale, ray, vec3(0.0), 1.0,
      -chamberTurn * 1.35, 0.0, limit / scale, reflection, scale);
    emission += tidalFrame(origin / scale, ray, vec3(0.0), 0.53846,
      chamberTurn, 1.0, limit / scale, reflection, scale);
    float gates = smoothstep(0.08, 0.9, journey);
    for (int i = 0; i < 8; i++) {
      float n = float(i);
      float angle = n * 0.7853981634;
      vec3 center = vec3(cos(angle) * 4.8,
        0.35 + 0.55 * sin(angle * 3.0 + uAltBeat * 0.013), sin(angle) * 4.8);
      vec2 turn = vec2(angle + sin(uBoxTurn.x) * 0.12 + uAltBeat * 0.005,
        0.18 * sin(angle + uAltBeat * 0.017));
      emission += tidalFrame(origin / scale, ray, center, 0.62,
        turn, n * 0.8, limit / scale, reflection, scale) * gates;
    }
    // Golden-ratio spans: each new structure surrounds all earlier ones.
    // Alternating turns make a dimensional rose rather than a cube lattice.
    for (int i = 0; i < 7; i++) {
      float n = float(i);
      float size = 1.8 * pow(PHI * PHI, n + 1.0);
      float reveal = smoothstep(n * 0.65 + 0.5, n * 0.65 + 1.35, journey);
      if (reveal < 0.001) continue;
      float sign = mod(n, 2.0) < 0.5 ? 1.0 : -1.0;
      // The lake must bisect each large cube along a symmetry plane.
      // Alternating flat and diagonal cuts preserve full square faces
      // across the reflection, even while the frames turn about vertical.
      float yaw = n * 0.366 + sign * (sin(uBoxTurn.x) * 0.11 + uAltBeat * 0.004)
        + gathering * 0.9;
      vec2 turn = vec2(yaw, mod(n, 2.0) * 0.7853981634);
      vec3 center = vec3(0.0, TIDAL_SEA / scale, 0.0);
      emission += tidalFrame(origin / scale, ray, center, size,
        turn, n * 1.618 + 3.0, limit / scale, reflection, scale) * reveal;
    }
    return emission;
  }

  vec3 tidalSky(vec3 ray, float journey) {
    float night = smoothstep(1.0, 7.0, journey);
    float horizon = exp(-abs(ray.y) * 18.0);
    vec3 sky = alternateSky(ray) * mix(0.78, 0.09, night);
    sky += mix(vec3(0.085, 0.009, 0.035), vec3(0.025, 0.012, 0.045), night) * horizon;
    sky += outerMicroStarfield(ray, vec2(0.0)) * night * 0.35;
    return sky;
  }

  vec3 tidalJourney(vec3 ray, float journey) {
    const float SEA = TIDAL_SEA;
    // Coordinate sizes stay modest even at the outermost architectural span.
    float distance = 3.46153846 * exp(journey);
    vec3 direction = normalize(uCameraPosition);
    vec3 origin = direction * distance;
    float waterDistance = 1000000.0;
    if (abs(ray.y) > 0.0001) {
      float hit = (SEA - origin.y) / ray.y;
      if (hit > 0.0) waterDistance = hit;
    }
    vec3 color = tidalSky(ray, journey);
    if (waterDistance < 999999.0) {
      vec3 point = origin + ray * waterDistance;
      float detail = 1.0 - smoothstep(12.0, 80.0, waterDistance);
      vec2 slope = vec2(sin(point.x * 1.7 + point.z * 0.6 + uAltBeat * 0.22),
        cos(point.z * 1.5 - point.x * 0.5 - uAltBeat * 0.17)) * detail * 0.025;
      vec3 normal = normalize(vec3(slope.x, 1.0, slope.y));
      float fresnel = 0.09 + 0.91 * pow(1.0 - abs(dot(normal, -ray)), 3.0);
      vec3 reflected = reflect(ray, normal);
      color = mix(vec3(0.003, 0.009, 0.019), tidalSky(reflected, journey), fresnel);
      vec3 mirrorOrigin = vec3(origin.x, 2.0 * SEA - origin.y, origin.z);
      vec3 mirrorRay = vec3(ray.x, -ray.y, ray.z);
      vec3 reflection = tidalArchitecture(mirrorOrigin, mirrorRay, journey, 1000000.0, true);
      float shimmer = 0.88 + 0.12 * sin(point.z * 2.3 + point.x * 0.45 + uAltBeat * 0.4) * detail;
      // Lift only the mirrored light, preserving the dark water between it.
      float approach = 1.0 - smoothstep(0.8, 7.4, journey);
      float reflectedLight = max(reflection.r, max(reflection.g, reflection.b));
      // Lift the faint outlines, with a shoulder that keeps bright glints soft.
      float roseGlow = reflectedLight * (8.0 / (1.0 + 7.0 * reflectedLight));
      vec3 roseReflection = mix(reflection, vec3(1.0, 0.24, 0.62) * roseGlow, 0.86);
      float mirrorVisibility = mix(0.30, 1.0, fresnel) * mix(1.4, 2.0, approach);
      color += roseReflection * mirrorVisibility * shimmer;
      // Soft, scale-aware rings of reflected light trace the cathedral's tides.
      float tideScale = exp(journey * 0.82);
      float radial = length(point.xz) / tideScale;
      float tide = abs(sin(radial * 0.62 - uAltBeat * 0.008));
      float aa = max(fwidth(radial) * 0.62, 0.014);
      float lines = 1.0 - smoothstep(0.0, aa * 2.0, tide);
      color += vec3(0.28, 0.035, 0.14) * lines * exp(-radial * 0.06)
        * smoothstep(0.7, 2.0, journey) * mix(0.35, 0.45, approach);
      if (origin.y < SEA) color *= vec3(0.3, 0.56, 0.68);
    }
    color += tidalArchitecture(origin, ray, journey, waterDistance, false);
    float ending = smoothstep(6.75, 7.4, journey);
    float centralAngle = length(cross(normalize(origin), ray));
    color += vec3(0.8, 0.12, 0.045) * exp(-pow(centralAngle / 0.0025, 2.0)) * ending;
    color += vec3(0.17, 0.025, 0.055) * exp(-centralAngle * 110.0) * ending * 0.3;
    return 1.0 - exp(-max(color, vec3(0.0)) * 1.05);
  }

  vec3 alternateReality(vec3 rayDirection) {
    float journey = max(0.0, log(uAltDistance / 180.0));
    vec3 distantRealm = vec3(0.0);
    if (journey > 0.0) {
      distantRealm = tidalJourney(rayDirection, journey);
      if (journey >= 0.8) return distantRealm;
    }
    vec3 altOrigin = normalize(uCameraPosition) * uAltDistance;
    vec2 innerTurn = uBoxTurn;
    vec2 outerTurn = -uBoxTurn * 1.35;

    float waterDistance;
    vec3 waterColor;
    bool hasWater = waterHit(altOrigin, rayDirection, waterDistance, waterColor);
    float opaqueDistance = hasWater ? waterDistance : 1000000.0;
    vec3 roomColor = hasWater ? waterColor : alternateSky(rayDirection);

    float sphereRadius = ${INNER_RADIUS};
    float sphereB = dot(altOrigin, rayDirection);
    float sphereC = dot(altOrigin, altOrigin) - sphereRadius * sphereRadius;
    float sphereDiscriminant = sphereB * sphereB - sphereC;
    if (sphereDiscriminant > 0.0) {
      float sphereRoot = sqrt(sphereDiscriminant);
      float nearSphereDistance = -sphereB - sphereRoot;
      float farSphereDistance = -sphereB + sphereRoot;
      float sphereDistance = nearSphereDistance > 0.0 ? nearSphereDistance : farSphereDistance;
      if (sphereDistance > 0.0 && sphereDistance < opaqueDistance) {
        vec3 spherePoint = altOrigin + rayDirection * sphereDistance;
        vec3 sphereNormal = normalize(spherePoint);
        vec3 viewDirection = -rayDirection;
        vec3 lightDirection = normalize(vec3(-0.38, 0.8, 0.46));
        vec3 halfDirection = normalize(lightDirection + viewDirection);
        float diffuse = max(dot(sphereNormal, lightDirection), 0.0);
        float specular = pow(max(dot(sphereNormal, halfDirection), 0.0), 112.0);
        float fresnel = pow(1.0 - max(dot(sphereNormal, viewDirection), 0.0), 4.0);
        float movingGlisten = pow(
          0.5 + 0.5 * sin(
            dot(spherePoint, normalize(vec3(0.72, 0.31, 0.61))) * 24.0
            - uAltBeat * 6.28318530718
          ),
          22.0
        );
        vec3 sphereColor = vec3(0.0007, 0.0008, 0.0011);
        sphereColor += vec3(0.012, 0.014, 0.019) * diffuse;
        sphereColor += vec3(0.52, 0.57, 0.66) * specular * (0.16 + movingGlisten * 0.46);
        sphereColor += vec3(0.09, 0.035, 0.12) * fresnel * 0.16;
        roomColor = clamp(sphereColor, 0.0, 0.28);
        opaqueDistance = sphereDistance;
      }
    }

    float beamDistance;
    vec4 roomBeam = alternateBeam(altOrigin, rayDirection, uAltBeat, beamDistance);
    if (beamDistance < opaqueDistance) {
      roomColor = roomColor * (1.0 - roomBeam.a * 0.8) + roomBeam.rgb;
    }

    vec3 outerPoint;
    vec3 outerNormal;
    vec2 outerUv;
    float outerEdgeDistance;
    float outerDistance;
    bool outerHit = boxShellHit(
      altOrigin,
      rayDirection,
      vec3(52.0),
      outerTurn,
      outerDistance,
      outerPoint,
      outerNormal,
      outerUv,
      outerEdgeDistance
    );

    vec3 innerPoint;
    vec3 innerNormal;
    vec2 innerUv;
    float innerEdgeDistance;
    float innerDistance;
    bool innerHit = boxShellHit(
      altOrigin,
      rayDirection,
      vec3(28.0),
      innerTurn,
      innerDistance,
      innerPoint,
      innerNormal,
      innerUv,
      innerEdgeDistance
    );

    float outerLines = boxPanelLines(outerUv, 0.085);
    float outerEdge = 1.0 - smoothstep(0.1, 2.4, outerEdgeDistance);
    vec3 outerNormalWorld = boxNormalToWorld(outerNormal, outerTurn);
    float outerFresnel = pow(1.0 - abs(dot(rayDirection, outerNormalWorld)), 2.4);
    float outerGlint = pow(max(dot(
      reflect(rayDirection, outerNormalWorld),
      normalize(vec3(-0.45, 0.72, 0.53))
    ), 0.0), 18.0);
    float outerSweep = pow(0.5 + 0.5 * sin(outerUv.x * 0.12 + outerUv.y * 0.045), 10.0);
    vec3 outerChrome = vec3(0.72, 0.025, 0.004) * (0.34 + outerFresnel * 0.8)
      + vec3(1.35, 0.31, 0.018) * (outerGlint + outerSweep * 0.28);
    outerChrome += vec3(1.3, 0.34, 0.035) * (outerLines * 0.16 + outerEdge * 0.28);
    float outerAlpha = clamp(
      0.28 + outerLines * 0.28 + outerEdge * 0.3 + outerFresnel * 0.26,
      0.28,
      0.82
    );
    outerChrome = mix(vec3(0.965, 0.95, 0.965), outerChrome, 0.86);

    vec3 innerNormalWorld = boxNormalToWorld(innerNormal, innerTurn);
    float innerLines = boxPanelLines(innerUv, 0.14);
    float innerEdge = 1.0 - smoothstep(0.08, 1.7, innerEdgeDistance);
    float innerFacing = 1.0 - abs(dot(rayDirection, innerNormalWorld));
    float innerFresnel = innerFacing * innerFacing * innerFacing;
    float innerGlint = pow(max(dot(
      reflect(rayDirection, innerNormalWorld),
      normalize(vec3(0.62, 0.48, -0.62))
    ), 0.0), 22.0);
    float innerSweep = pow(0.5 + 0.5 * sin(innerUv.x * 0.18 - innerUv.y * 0.075), 12.0);
    vec3 innerChrome = vec3(0.48, 0.004, 0.008) * (0.38 + innerFresnel)
      + vec3(1.28, 0.095, 0.025) * (innerGlint + innerSweep * 0.32);
    innerChrome += vec3(1.24, 0.11, 0.025) * (innerLines * 0.19 + innerEdge * 0.32);
    float innerAlpha = clamp(
      0.2 + innerLines * 0.4 + innerEdge * 0.38 + innerFresnel * 0.34,
      0.2,
      0.74
    );
    innerChrome = mix(vec3(0.97, 0.89, 0.9), innerChrome, 0.9);

    bool outerVisible = outerHit && outerDistance < opaqueDistance;
    bool innerVisible = innerHit && innerDistance < opaqueDistance;
    if (outerVisible && innerVisible) {
      if (outerDistance > innerDistance) {
        roomColor = mix(roomColor, outerChrome, outerAlpha);
        roomColor = mix(roomColor, innerChrome, innerAlpha);
      } else {
        roomColor = mix(roomColor, innerChrome, innerAlpha);
        roomColor = mix(roomColor, outerChrome, outerAlpha);
      }
    } else if (outerVisible) {
      roomColor = mix(roomColor, outerChrome, outerAlpha);
    } else if (innerVisible) {
      roomColor = mix(roomColor, innerChrome, innerAlpha);
    }

    if (altOrigin.y < WATER_Y) {
      float waterDepth = WATER_Y - altOrigin.y;
      float underwaterFog = clamp(0.18 + waterDepth * 0.012, 0.18, 0.82);
      float caustic = 0.5 + 0.5 * sin(
        rayDirection.x * 27.0 + rayDirection.z * 19.0 + uAltBeat * 2.4
      );
      roomColor = mix(roomColor, vec3(0.002, 0.027, 0.043), underwaterFog);
      roomColor += vec3(0.012, 0.08, 0.09) * caustic * (1.0 - underwaterFog) * 0.16;
    }

    return mix(clamp(roomColor, 0.0, 1.0), distantRealm, smoothstep(0.0, 0.8, journey));
  }

  // Fixed-work analytic hierarchy. Only the nearest sphere and its visible
  // children are shaded; subpixel descendants dissolve into a starry density.
  vec3 matrixSphereStars(vec2 uv, float seed) {
    vec2 cell = floor(uv * 94.0);
    vec2 local = fract(uv * 94.0) - 0.5;
    float h = hash21(cell + seed * 17.3);
    vec2 offset = vec2(hash21(cell + seed), hash21(cell + 7.1 + seed)) - 0.5;
    float pin = exp(-dot(local - offset * 0.62, local - offset * 0.62) * 180.0);
    float presence = smoothstep(0.91, 0.985, h);
    float detail = 1.0 - smoothstep(0.35, 1.2, length(fwidth(uv * 94.0)));
    return mix(vec3(0.38, 0.65, 1.0), vec3(1.0, 0.68, 0.9), h)
      * (pin * presence * detail * 1.8 + (1.0 - detail) * 0.0015);
  }

  ${amethystShader}

  float matrixSphereHit(vec3 origin, vec3 ray, out vec3 center, out float id) {
    float nearest = 1000.0;
    center = vec3(0.0);
    id = 0.0;
    float gathering = smoothstep(0.01, 2.6, uAscension);
    float sphereRadius = mix(1.0, 0.018, smoothstep(2.55, 3.85, uAscension));
    for (int i = 0; i < ${centers.length}; i++) {
      vec3 c = crystals[i] * crystalSpacing * (1.0 - gathering);
      vec3 oc = origin - c;
      float b = dot(oc, ray);
      // Avoid subtracting large squared distances on mobile GPUs.
      vec3 closest = oc - ray * b;
      float d = sphereRadius * sphereRadius - dot(closest, closest);
      if (d < 0.0) continue;
      float root = sqrt(d);
      float t = -b - root;
      if (t < 0.001) t = -b + root;
      if (t > 0.001 && t < nearest) {
        nearest = t; center = c;
        id = dot(crystals[i], vec3(13.1, 47.3, 83.7));
      }
    }
    return nearest;
  }

  vec3 matrixSurface(vec3 origin, vec3 ray, vec3 center, float nearest, float id, float generation) {
    vec3 n = normalize(origin + ray * nearest - center);
    float facing = abs(dot(n, -ray));
    float rim = pow(1.0 - facing, 2.7);
    vec2 uv = vec2(atan(n.z, n.x) * 0.159154943, n.y * 0.5);
    vec3 pearl = mix(vec3(0.18, 0.4, 0.58), vec3(0.53, 0.18, 0.47),
      0.5 + 0.5 * sin(id * 0.21 + n.y * 2.0 + generation * 0.7));
    float shell = smoothstep(0.035, 0.3, facing);
    vec3 color = vec3(0.002, 0.003, 0.011) + pearl * rim * 0.8;
    color += matrixSphereStars(uv, id + generation * 9.0) * shell;
    color += matrixSphereStars(uv * 1.73 + n.z * 0.08, id + 37.0)
      * shell * 0.72;
    // A miniature cosmic core keeps the black-hole/jet silhouette readable
    // after its original ray-marched image becomes smaller than a pixel.
    vec3 impact = origin + ray * max(dot(center - origin, ray), 0.0) - center;
    // Keep the miniature jets aligned with the physical tethers as the
    // camera rolls. Use the local sightline even near the viewport edges.
    vec3 coreRight = cross(ray, vec3(0.0, 1.0, 0.0));
    coreRight = dot(coreRight, coreRight) > 0.00001 ? normalize(coreRight) : uCameraRight;
    vec2 coreUv = vec2(dot(impact, coreRight), dot(impact, cross(coreRight, ray)));
    // The reference's luminous depth: refracted star layers, green/gold
    // nebular haze and fine radial light around each tiny cosmic center.
    float mistField = noise2(coreUv * 2.8 + vec2(id * 0.17, generation))
      * 0.68 + noise2(n.zx * 4.1 + id * 0.13) * 0.32;
    vec3 mistTint = mix(vec3(0.035, 0.28, 0.15), vec3(0.29, 0.13, 0.035),
      smoothstep(0.3, 0.75, mistField));
    color += mistTint * smoothstep(0.32, 0.78, mistField) * shell * 0.24;
    float coreRadius = length(coreUv);
    float coreAngle = atan(coreUv.y, coreUv.x);
    float spokes = pow(0.5 + 0.5 * cos(coreAngle * 37.0 + id), 46.0)
      + pow(0.5 + 0.5 * cos(coreAngle * 23.0 - id), 58.0) * 0.45;
    float starWidth = max(0.008, length(fwidth(coreUv)) * 0.7);
    float centralStar = exp(-pow(coreRadius / starWidth, 2.0));
    float centralGlow = exp(-coreRadius * 13.0);
    color += vec3(0.94, 1.0, 0.83) * centralStar * 0.95;
    color += vec3(0.14, 0.44, 0.27) * centralGlow * 0.11;
    color += vec3(0.5, 0.62, 0.38) * spokes * exp(-coreRadius * 6.0)
      * smoothstep(0.015, 0.045, coreRadius) * 0.14;
    float ringRadius = length(coreUv * vec2(1.0, 1.55));
    float miniatureRing = exp(-pow((ringRadius - 0.105) / 0.018, 2.0));
    float miniatureDisk = exp(-pow(coreUv.y / 0.014, 2.0))
      * (1.0 - smoothstep(0.12, 0.38, abs(coreUv.x)));
    float miniatureJet = exp(-pow(coreUv.x / 0.014, 2.0))
      * smoothstep(0.11, 0.16, abs(coreUv.y))
      * (1.0 - smoothstep(0.5, 0.72, abs(coreUv.y)));
    float nativeCosmos = 1.0 - step(0.5, generation);
    color += vec3(0.9, 0.12, 0.016) * (miniatureRing * 0.45 + miniatureDisk * 0.52) * nativeCosmos;
    color += vec3(0.52, 0.14, 0.86) * miniatureJet * 0.65 * nativeCosmos;
    vec3 halfVector = normalize(normalize(vec3(-0.6, 0.75, 0.5)) - ray);
    float glint = pow(max(dot(n, halfVector), 0.0), 100.0);
    float facet = pow(max(dot(n, normalize(vec3(0.7, 0.2, 0.68))), 0.0), 18.0);
    color += vec3(0.6, 0.76, 1.0) * glint * 0.8;
    color += pearl * facet * 0.06;
    return color;
  }

  vec3 matrixGeneration(vec3 origin, vec3 ray, float generation, float zoom) {
    vec3 center;
    float id;
    float t = matrixSphereHit(origin, ray, center, id);
    vec3 color = crystalLinks(origin, ray, t);
    if (t > 999.0) return color + vec3(0.0003, 0.0002, 0.0007);
    color += matrixSurface(origin, ray, center, t, id, generation);
    // These are actual 3D child clusters, not a repeated pattern painted on
    // the parent. Their transforms match the previous scale exactly, so it
    // remains nested inside the newly revealed parent as the zoom proceeds.
    vec3 childOrigin = (origin - center) * 6.85410196625;
    float weight = 0.94;
    for (int depth = 0; depth < 3; depth++) {
      if (float(depth) >= uMatrixDepth) break;
      float childGeneration = generation - float(depth) - 1.0;
      if (childGeneration < 0.0) break;
      t = matrixSphereHit(childOrigin, ray, center, id);
      if (depth == 0) color += crystalLinks(childOrigin, ray, t) * weight;
      if (t > 999.0) break;
      vec3 childNormal = normalize(childOrigin + ray * t - center);
      float resolvable = 1.0 - smoothstep(0.12, 0.45, length(fwidth(childNormal)));
      color += matrixSurface(childOrigin, ray, center, t, id, childGeneration) * weight * resolvable;
      if (resolvable < 0.01) break;
      childOrigin = (childOrigin - center) * 6.85410196625;
      weight *= 0.9;
    }
    return color;
  }

  vec3 matrixView(vec3 ray, float zoom) {
    const float SCALE = 6.85410196625; // phi^4
    float level = min(floor(zoom), 6.0);
    float phase = zoom - level;
    vec3 direction = normalize(uCameraPosition);
    // The final crystal turns before gathering into a single distant seed.
    float turn = smoothstep(6.55, 7.08, zoom) * 3.14159265 + uAscension * 0.22 * uMotion;
    ray = rotateX(rotateY(ray, turn * 0.38), turn);
    direction = rotateX(rotateY(direction, turn * 0.38), turn);
    float distance = 1.652173913 * pow(SCALE, phase);
    vec3 a = matrixGeneration(direction * distance, ray, level, zoom);
    if (level < 6.0 && phase > 0.82) {
      vec3 b = matrixGeneration(direction * (distance / SCALE), ray, level + 1.0, zoom);
      a = mix(a, b, smoothstep(0.82, 1.0, phase));
    }
    return a;
  }

  ${cloudRealmShader}

  float portalCrystalFold(vec3 p) {
    // The guide pyramid's exact four-fold engraving, sampled once per wall.
    float f = 0.0; float weight = 0.5;
    for (int i = 0; i < 4; i++) {
      p = abs(p) / clamp(dot(p, p), 0.28, 2.0) - vec3(0.72, 0.63, 0.65);
      f += exp(-abs(p.x + p.y - p.z) * 12.0) * weight;
      weight *= 0.52;
    }
    return f;
  }

  float portalProgress() {
    return uPortalReturning > 0.5 ? 2.0 * (1.0 - uRealityMix) : uRealityMix;
  }

  float portalOpening() {
    if (uPortalReturning > 0.5) return 1.0 - smoothstep(0.0, 0.34, portalProgress());
    return max(1.0 - smoothstep(0.0, 0.34, uRealityMix),
      smoothstep(0.66, 1.0, uRealityMix));
  }

  vec3 portalTunnel(vec2 screenPoint) {
    float progress = portalProgress();
    bool returning = uPortalReturning > 0.5;
    vec3 pupilColor = returning ? vec3(247.0, 251.0, 255.0) / 255.0 : vec3(0.97, 0.985, 1.0);
    if (uMotion < 0.5) {
      float exitLight = returning ? smoothstep(0.68, 1.0, progress) : 0.0;
      return mix(vec3(0.86, 0.73, 0.46), pupilColor, exitLight);
    }
    float r = length(screenPoint);
    float travel = progress * 8.0;
    float tunnelScale = mix(1.0, 0.65, smoothstep(0.36, 0.66, progress));
    // An analytic tapered octagonal wall: perspective depth increases toward
    // the pupil. No march, texture, extra scene or extra render pass.
    float depth = -log(max(r * tunnelScale, 0.018)) * 1.35;
    float twist = travel * 0.13 + depth * 0.22;
    float c = cos(twist), s = sin(twist);
    vec2 q = mat2(c, -s, s, c) * (screenPoint * tunnelScale);
    float angle = atan(q.y, q.x + 0.0000001);
    float facetAngle = floor(angle / 0.7853981634 + 0.5) * 0.7853981634;
    vec2 facet = vec2(cos(facetAngle), sin(facetAngle));
    depth = -log(max(dot(q, facet), 0.018)) * 1.35;
    vec3 ray = normalize(vec3(q, 1.62));
    float hit = 1.15 / max(dot(ray.xy, facet) + ray.z * 0.075, 0.075);
    vec3 wall = ray * hit;
    vec3 n = normalize(vec3(-facet, -0.075));
    vec3 reflected = reflect(ray, n);
    float facing = abs(dot(n, -ray));
    float light = max(dot(n, normalize(vec3(-0.4, 0.8, 1.0))), 0.0);

    vec3 local = vec3(wall.xy, depth + travel * 0.6);
    vec3 flowing = local * 2.1;
    flowing.x += sin(local.y * 1.6 + travel * 0.19) * 0.22;
    flowing.y -= travel * 0.09;
    flowing.z += sin(local.x * 1.5 - travel * 0.13) * 0.16;
    float fold = portalCrystalFold(flowing);
    // Spiral the disk's own violet-to-white heat palette around the moving
    // crystal folds. Keep the facet reflections independent of the color flow.
    float spiral = 3.0 * angle + 3.6 * depth - travel * 0.49;
    float current = 0.5 + 0.5 * sin(spiral + 1.5 * fold
      + 0.7 * sin(2.0 * angle - depth * 4.0 + travel * 0.32));
    float chrome = pow(0.5 + 0.5 * sin(reflected.y * 9.0 + reflected.x * 3.0), 6.0);
    float sheen = pow(0.5 + 0.5 * sin(local.y * 6.0
      + local.x * 3.0 - travel * 0.36 + fold * 4.0), 5.0);
    // Wrap a whole number of gas tiles around the angular seam. The fine
    // streaks ride the same spiral as the broad bands and bend at the folds.
    vec2 flowUV = vec2(depth * 0.21 + travel * 0.055, spiral * 0.318309886 + fold * 0.38);
    float eddy = textureLod(uDiskNoise, flowUV, 0.0).r - 0.5;
    float fiber = textureLod(uDiskNoise, flowUV * vec2(2.0, 4.0)
      + vec2(-travel * 0.025, eddy * 0.55), 0.0).r - 0.5;
    float heat = 0.16 + 0.65 * current + 0.29 * fold + 0.09 * sheen
      + 0.36 * eddy + 0.24 * fiber;
    vec3 fire = accretionColor(heat);
    float relief = 0.39 + 0.57 * fold + 0.24 * light + 0.13 * (1.0 - facing);
    vec3 crystal = fire * relief * (0.56 + 0.94 * current);
    crystal += accretionColor(0.81 + 0.19 * current) * (0.07 * chrome + 0.08 * sheen);

    // Receding octagonal ribs and long facet seams make the depth readable.
    float ribPhase = depth * 4.8 + travel * 1.65;
    float ribWidth = max(fwidth(ribPhase) * 1.25, 0.025);
    float ribs = 1.0 - smoothstep(0.0, ribWidth, abs(sin(ribPhase)));
    float facetPhase = sin(angle * 4.0 + 1.5707963268);
    float seams = 1.0 - smoothstep(0.0, max(fwidth(facetPhase) * 1.4, 0.014), abs(facetPhase));
    float distant = smoothstep(0.2, 4.7, depth);
    crystal *= mix(0.94, 0.24, distant);
    crystal += accretionColor(0.56 + 0.42 * current) * (ribs * 0.38 + seams * 0.32)
      * (1.0 - smoothstep(3.7, 5.3, depth));
    crystal = 1.0 - exp(-crystal * 1.24);
    float pupil = exp(-r * r * tunnelScale * tunnelScale / 0.0012);
    crystal += pupilColor * pupil * 1.3;
    if (progress > 0.49) {
      float aspect = uResolution.x / max(uResolution.y, 1.0);
      float screenRadius = length(vec2(aspect, 1.0)) + 0.22;
      float lightSpread;
      if (returning) {
        // Fill the viewport with the same light that opens the destination page.
        lightSpread = pow(smoothstep(0.49, 1.0, progress), 1.35);
      } else {
        float lightLead = 0.16 * smoothstep(0.49, 0.72, progress)
          * (1.0 - smoothstep(0.93, 1.0, progress));
        lightSpread = pow(portalOpening(), 1.12) + lightLead;
      }
      float lightRadius = screenRadius * lightSpread;
      float lightMask = (1.0 - smoothstep(lightRadius - 0.075, lightRadius + 0.075, r))
        * smoothstep(0.0, 0.09, lightRadius);
      crystal = mix(crystal, pupilColor, lightMask * (returning ? 1.0 : 0.94));
    }
    return crystal;
  }

  vec3 portalAperture(vec3 color, vec2 screenPoint) {
    if (uRealityMix < 0.001 || uRealityMix > 0.999) return color;
    float aperture = portalOpening();
    if (uMotion < 0.5) return mix(portalTunnel(screenPoint), color, aperture);
    float radius = (length(vec2(uResolution.x / uResolution.y, 1.0)) + 0.22)
      * pow(aperture, 1.12);
    float edge = length(screenPoint) - radius;
    float inside = (1.0 - smoothstep(-0.035, 0.045, edge))
      * smoothstep(0.0, 0.025, radius);
    if (inside >= 0.999) return color;
    return mix(portalTunnel(screenPoint), color, inside);
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    p.x *= uResolution.x / max(uResolution.y, 1.0);
    vec2 screenPoint = p;

    // Distort the existing rays, rather than adding an overlay or another pass.
    if (uPointerPull > 0.001) {
      vec2 delta = p - uPointerLens * 0.18;
      float field = exp(-dot(delta, delta) * 7.5) * uPointerPull;
      p += (p * 0.075 + vec2(-p.y, p.x) * 0.009) * field;
    }
    if (uRealityMix > 0.001 && uRealityMix < 0.999 && uMotion > 0.5) {
      float envelope = 1.0 - abs(uRealityMix * 2.0 - 1.0);
      float gather = envelope * envelope;
      float twist = gather * 0.58 / (1.0 + length(p) * 1.8);
      float c = cos(twist), s = sin(twist);
      p = mat2(c, -s, s, c) * p;
      p *= 1.0 + gather * 3.0;
    }

    vec3 ro = uCameraPosition;
    vec3 rd = normalize(
      uCameraForward * 1.62 +
      uCameraRight * p.x +
      uCameraUp * p.y
    );
    vec3 viewRay = rd;

    if (uCloudRealm > 0.999) {
      gl_FragColor = vec4(cloudRealm(p), 1.0); return;
    }
    if (uAscension > 0.0) {
      vec3 gathered = 1.0 - exp(-matrixView(viewRay, uMacroZoom) * 1.24);
      float r = length(p);
      float spark = smoothstep(2.8, 3.85, uAscension)
        * (1.0 - smoothstep(4.2, 5.0, uAscension));
      float pin = exp(-r * r / max(0.000006, 5.0 / (uResolution.y * uResolution.y)));
      float flare = exp(-r * 24.0) * 0.18
        + exp(-abs(p.x) * 650.0 - abs(p.y) * 24.0) * 0.42
        + exp(-abs(p.y) * 650.0 - abs(p.x) * 24.0) * 0.42;
      gathered += vec3(1.0, 0.94, 0.82) * (pin + flare) * spark;
      float bloom = smoothstep(3.85, 6.4, uAscension);
      float bubbleRadius = mix(0.0, length(vec2(uResolution.x / uResolution.y, 1.0)) + 0.4, bloom);
      float inside = (1.0 - smoothstep(bubbleRadius - 0.08, bubbleRadius + 0.03, r))
        * smoothstep(3.85, 4.1, uAscension);
      float shell = exp(-pow((r - bubbleRadius) / 0.028, 2.0)) * smoothstep(3.85, 4.1, uAscension);
      vec3 color = mix(gathered, cloudRealm(p), inside);
      color += shell * vec3(0.82, 0.72, 0.94) * (1.0 - bloom) * 0.6;
      gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0); return;
    }

    // The tunnel completely covers the pose change. Skip the underlying
    // black-hole marcher and alternate world throughout this middle span.
    if (uPortalReturning > 0.5 ? portalProgress() >= 0.34
      : (uRealityMix >= 0.34 && uRealityMix <= 0.66)) {
      gl_FragColor = vec4(portalTunnel(screenPoint), 1.0); return;
    }
    if (uRealityMix >= 0.5) {
      gl_FragColor = vec4(portalAperture(alternateReality(viewRay), screenPoint), 1.0);
      return;
    }

    // Macro pixels bypass the expensive accretion-disk marcher entirely.
    // Within the original radius this branch is absent, preserving that view.
    float matrixBlend = smoothstep(0.0, 0.58, uMacroZoom);
    vec3 macroColor = vec3(0.0);
    float centralAperture = 1.0;
    if (uMacroZoom > 0.0 && uRealityMix < 0.001) {
      macroColor = matrixView(viewRay, uMacroZoom);
      vec3 macroOrigin = normalize(ro) * (1.652173913 * pow(6.85410196625, uMacroZoom));
      float b = dot(macroOrigin, viewRay);
      float apertureDistance = max(0.0, dot(macroOrigin, macroOrigin) - b * b);
      float edgeAA = max(fwidth(apertureDistance), 0.002);
      centralAperture = 1.0 - smoothstep(1.0 - edgeAA, 1.0 + edgeAA, apertureDistance);
      centralAperture *= 1.0 - smoothstep(0.7, 1.1, uMacroZoom);
      if (matrixBlend > 0.999 && centralAperture < 0.001) {
        float macroVignette = 1.0 - smoothstep(0.52, 1.4, length(p * vec2(0.62, 0.78))) * 0.46;
        gl_FragColor = vec4(1.0 - exp(-macroColor * macroVignette * 1.24), 1.0); return;
      }
      // Bounded physical camera, widening the sampling ray instead of moving
      // it beyond the range supported by the original black-hole integrator.
      float magnification = pow(6.85410196625, uMacroZoom);
      rd = normalize(uCameraForward * 1.62
        + (uCameraRight * p.x + uCameraUp * p.y) * magnification);
      viewRay = rd;
    }

    vec3 radiance = vec3(0.0);
    float closest, swallowed;
    #ifdef RADIAL_GRAVITY
      vec3 inward = -normalize(ro);
      float axial = dot(rd, inward);
      vec3 lateral = rd - axial * inward;
      float side = length(lateral);
      float angle = atan(side, axial);
      vec4 path = texture2D(uGravity, vec2(angle / 1.6, 0.5));
      rd = normalize(path.x * lateral / max(side, 0.000001) + path.y * inward);
      closest = path.z;
      swallowed = path.w;
    #else
      traceGravity(ro, rd, closest, swallowed);
    #endif

    if (swallowed < 0.5) {
      float skyGuard = mix(0.78, 1.0, smoothstep(1.05, 2.4, closest));
      vec3 distantSky = starfield(rd, vUv * 2.0 - 1.0);
      distantSky += outerMicroStarfield(viewRay, vUv * 2.0 - 1.0) * mix(
        0.78,
        1.0,
        smoothstep(1.4, 4.0, closest)
      );
      distantSky += crystallineComet(rd, uCometBeat);
      radiance += distantSky * skyGuard;
    }

    radiance += quasarJets(ro, viewRay, uCosmicBeat) * (1.0 + 0.25 * uEnergy.y);
    float centerT = max(dot(-ro, viewRay), 0.0);
    float centerDistance = length(ro + viewRay * centerT);
    float whitePoint = exp(-pow(centerDistance / 0.022, 2.0));
    float pointGlow = exp(-pow(centerDistance / 0.105, 2.0));
    radiance += vec3(0.92, 0.98, 1.35) * whitePoint * 3.0;
    radiance += vec3(0.14, 0.48, 1.1) * pointGlow * 0.18;
    if (centerDistance < 0.92) {
      radiance += energyNodes(ro, viewRay, uCosmicBeat) * (1.0 + 0.68 * uEnergy.y);
    }
    vec4 disk = accretionDisk(ro, viewRay);
    // The inner fibers have their own highlight response. Keep their
    // chroma through the pass instead of dimming the whole disk.
    float exposure = mix(0.90, 1.0, smoothstep(4.5, 10.6, length(ro)));
    radiance = radiance * (1.0 - disk.a) + disk.rgb * exposure * (1.0 + 0.22 * uEnergy.x);

    float vignette = 1.0 - smoothstep(0.52, 1.4, length(p * vec2(0.62, 0.78))) * 0.46;
    if (uMacroZoom > 0.0 && uRealityMix < 0.001) {
      radiance = mix(radiance, macroColor, matrixBlend * (1.0 - centralAperture));
      // Add the clear crystal rim around the original cosmic sphere.
      radiance += macroColor * matrixBlend * centralAperture * 0.5;
      radiance = mix(radiance, macroColor, smoothstep(0.7, 1.1, uMacroZoom));
    }
    radiance *= vignette;
    radiance = 1.0 - exp(-radiance * 1.24);
    gl_FragColor = vec4(portalAperture(radiance, screenPoint), 1.0);
  }
`;

const quaOrbVertexShader = /* glsl */ `
  varying vec2 vOrbUv;
  varying vec3 vOrbNormal;
  varying vec3 vOrbViewDirection;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vOrbUv = uv;
    vOrbNormal = normalize(normalMatrix * normal);
    vOrbViewDirection = normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const quaOrbFragmentShader = /* glsl */ `
  precision highp float;

  uniform float uTime;
  varying vec2 vOrbUv;
  varying vec3 vOrbNormal;
  varying vec3 vOrbViewDirection;

  float glyphBox(vec2 point, vec2 halfSize) {
    vec2 distanceToEdge = abs(point) - halfSize;
    return length(max(distanceToEdge, 0.0))
      + min(max(distanceToEdge.x, distanceToEdge.y), 0.0);
  }

  void main() {
    vec3 normalDirection = normalize(vOrbNormal);
    vec3 viewDirection = normalize(vOrbViewDirection);
    vec3 lightDirection = normalize(vec3(-0.48, 0.72, 0.82));
    float diffuseLight = max(dot(normalDirection, lightDirection), 0.0);
    float fresnel = pow(
      1.0 - clamp(dot(normalDirection, viewDirection), 0.0, 1.0),
      2.25
    );
    float highlight = pow(
      max(
        dot(reflect(-lightDirection, normalDirection), viewDirection),
        0.0
      ),
      110.0
    );

    float longitude = mod(vOrbUv.x - 0.25 + 0.5, 1.0) - 0.5;
    float latitude = vOrbUv.y - 0.5;
    float longitudeRadians = longitude * 6.28318530718;
    float latitudeRadians = latitude * 3.14159265359;
    float pearlFlow = 0.5 + 0.5 * sin(
      longitudeRadians * 3.0
        + latitudeRadians * 3.2
        + sin(latitudeRadians * 6.0 - uTime * 0.13) * 1.4
        + uTime * 0.18
    );
    float blueFlow = 0.5 + 0.5 * sin(
      longitudeRadians * 4.0
        - latitudeRadians * 4.15
        - uTime * 0.11
    );

    float helixDistanceA = abs(sin(
      longitudeRadians * 2.0
        + latitudeRadians * 3.15
        + sin(latitudeRadians * 2.0) * 0.28
        + uTime * 0.045
    ));
    float helixDistanceB = abs(sin(
      longitudeRadians * 2.0
        - latitudeRadians * 3.15
        - sin(latitudeRadians * 2.0) * 0.28
        - 0.92
        + uTime * 0.045
    ));
    float bioCircuit = 1.0 - smoothstep(
      0.025,
      0.095,
      min(helixDistanceA, helixDistanceB)
    );
    float nodeField = max(
      cos(longitudeRadians * 6.0 + latitudeRadians * 0.7)
        * cos(latitudeRadians * 7.0 - longitudeRadians),
      0.0
    );
    float crystalNodes = pow(nodeField, 20.0);
    float innerCaustic = pow(
      0.5 + 0.5 * sin(
        longitudeRadians * 3.0
          - latitudeRadians * 5.0
          + sin(longitudeRadians * 2.0 + uTime * 0.12)
          + uTime * 0.09
      ),
      8.0
    );
    float livingPulse = 0.8 + 0.2 * sin(
      uTime * 0.42
        + longitudeRadians * 2.0
        - latitudeRadians * 2.4
    );

    vec3 pinkPearl = vec3(0.9, 0.45, 0.67);
    vec3 aquaBiolight = vec3(0.42, 0.86, 1.08);
    vec3 amethystBiolight = vec3(0.69, 0.48, 1.02);
    // Saturated mineral inclusions, with enough transmitted light for black inlay.
    vec3 clearQuartz = mix(vec3(0.12, 0.45, 0.95), vec3(0.66, 0.19, 0.88), pearlFlow);
    clearQuartz = mix(clearQuartz, vec3(0.96, 0.28, 0.60), blueFlow * pearlFlow * 0.82);
    vec3 surfaceColor = clearQuartz * (0.88 + blueFlow * 0.12) + vec3(0.10, 0.085, 0.13);
    vec3 iridescence = 0.5 + 0.5 * cos(
      5.8 * fresnel + uTime * 0.08 + vec3(0.0, 2.05, 4.1)
    );
    vec3 color = surfaceColor * (0.58 + diffuseLight * 0.42);
    color += iridescence * fresnel * 0.26;
    color += vec3(0.96, 0.98, 1.0) * highlight * 1.8;
    vec3 circuitColor = mix(
      aquaBiolight,
      amethystBiolight,
      0.5 + 0.5 * sin(longitudeRadians + latitudeRadians * 2.0)
    );
    color += circuitColor
      * bioCircuit
      * livingPulse
      * (0.015 + fresnel * 0.018);
    color += vec3(0.82, 0.91, 1.28)
      * crystalNodes
      * (0.065 + highlight * 0.18);
    color += mix(aquaBiolight, pinkPearl, pearlFlow)
      * innerCaustic
      * 0.025
      * (1.0 - fresnel);
    color += vec3(0.28, 0.12, 0.62) * fresnel * fresnel * 0.055;

    vec2 artworkPoint = vec2(longitude * 2.0, latitude);
    // Opaque black inlays and circular counters follow the supplied
    // geometric wordmark reference; all marks remain part of the 3D surface.
    vec2 qPoint = artworkPoint - vec2(-0.194, 0.0);
    float qBody = max(
      glyphBox(qPoint, vec2(0.068, 0.079)),
      -(length(qPoint) - 0.038)
    );
    vec2 qTailPoint = qPoint - vec2(0.042, -0.042);
    vec2 qTailAxes = vec2(
      qTailPoint.x - qTailPoint.y,
      qTailPoint.x + qTailPoint.y
    ) * 0.70710678118;
    float qDistance = min(qBody, glyphBox(qTailAxes, vec2(0.057, 0.011)));

    vec2 uPoint = artworkPoint;
    float uCounter = min(
      length(uPoint - vec2(0.0, -0.012)) - 0.033,
      glyphBox(uPoint - vec2(0.0, 0.05), vec2(0.033, 0.062))
    );
    float uDistance = max(glyphBox(uPoint, vec2(0.064, 0.079)), -uCounter);

    vec2 aPoint = artworkPoint - vec2(0.194, 0.0);
    float aOuter = max(
      (abs(aPoint.x) + 0.48125 * aPoint.y - 0.0385) / 1.1098,
      -aPoint.y - 0.079
    );
    float aCounter = min(
      length(aPoint - vec2(0.0, -0.008)) - 0.022,
      glyphBox(aPoint - vec2(0.0, -0.058), vec2(0.006, 0.03))
    );
    float aDistance = max(aOuter, -aCounter);
    float artworkDistance = min(qDistance, min(uDistance, aDistance));
    float artworkMask = 1.0 - smoothstep(-0.0025, 0.003, artworkDistance);
    float artworkAura = 1.0 - smoothstep(0.003, 0.01, artworkDistance);
    float engravedEdge = max(artworkAura - artworkMask, 0.0);
    vec3 letterInk = vec3(0.0012, 0.0015, 0.0021);
    vec3 artworkColor = letterInk + vec3(0.008, 0.01, 0.016) * highlight * 0.22;
    color *= 1.0 - engravedEdge * 0.18;
    color += vec3(0.82, 0.9, 1.0) * engravedEdge * 0.035;
    color = mix(color, artworkColor, artworkMask);
    float glassAlpha = mix(0.88, 0.97, fresnel);
    gl_FragColor = vec4(color, mix(glassAlpha, 1.0, artworkMask));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ANIMATION_BPM = 135;

type PortalExitPose = { azimuth: number; elevation: number; boxYaw: number; boxPitch: number };

function readPortalBackPose(): PortalExitPose | null {
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (navigation?.type !== 'back_forward' && navigation?.type !== 'reload') return null;
  const pose = window.history.state?.quaPortalExit;
  return pose && [pose.azimuth, pose.elevation, pose.boxYaw, pose.boxPitch].every(Number.isFinite) ? pose : null;
}

export default function BlackHoleExperience({release}: {release: () => void}) {
  const [portalBackPose] = useState(readPortalBackPose);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trackRef = useRef<ReturnType<typeof createSoundtrack> | null>(null);
  const soundRequest = useRef(0);
  const intent = useRef<'auto' | 'waiting' | 'playing' | 'muted'>('auto');
  const [sound, setSound] = useState<'off' | 'waiting' | 'on' | 'retry'>('waiting');
  const flight = useRef<FlightHandler | null>(null);
  const [entering, setEntering] = useState(false);

  const playSound = async (mode: 'auto' | 'gesture' | 'button' | 'touch') => {
    const id = ++soundRequest.current;
    intent.current = mode === 'auto' ? 'auto' : 'playing';
    if (mode === 'button') setSound('on');
    let started = false;
    try {
      trackRef.current ??= createSoundtrack(new AudioContext());
      started = await trackRef.current.start(mode);
    } catch {
      // Keep the flight usable if audio is unavailable.
    }
    if (id !== soundRequest.current) return;
    intent.current = started ? 'playing' : 'waiting';
    setSound(started ? 'on' : mode === 'button' ? 'retry' : 'waiting');
  };
  const pauseSound = () => {
    soundRequest.current++;
    intent.current = 'muted';
    trackRef.current?.pause();
    setSound('off');
  };
  const unlockSound = () => {
    if (intent.current === 'waiting' || intent.current === 'auto') void playSound('gesture');
    else if (intent.current === 'playing') trackRef.current?.enableAnalysis();
  };
  useEffect(() => {
    void playSound('auto');
    return () => {
      soundRequest.current++;
      trackRef.current?.dispose();
      trackRef.current = null;
    };
  }, []);
  const guideChoiceRef = useRef<((choice: GuideChoice) => void) | null>(null);
  const guidePanelRef = useRef<HTMLElement>(null);
  const guideTurnRef = useRef(0);
  const guideSteerRef = useRef(0);
  const guideDragRef = useRef<{ id: number; x: number } | null>(null);
  const [alternateRealityActive, setAlternateRealityActive] = useState(Boolean(portalBackPose));
  const [supported, setSupported] = useState(true);
  const [ascensionActive, setAscensionActive] = useState(false);
  const [guideStage, setGuideStage] = useState<GuideStage>('hidden');

  useEffect(() => {
    if (guideStage === 'hidden') return;
    guidePanelRef.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    const onGuideKey = (event: KeyboardEvent) => {
      if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === '0' || event.key === '1') {
        event.preventDefault();
        guideChoiceRef.current?.(event.key === '0' ? 0 : 1);
      }
    };
    window.addEventListener('keydown', onGuideKey);
    return () => window.removeEventListener('keydown', onGuideKey);
  }, [guideStage]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const shell = canvas.parentElement;

    let renderer: THREE.WebGLRenderer;

    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    } catch {
      window.setTimeout(() => setSupported(false), 0);
      return;
    }

    const initialBounds = canvas.getBoundingClientRect();
    const initialWidth = Math.max(1, Math.round(initialBounds.width));
    const initialHeight = Math.max(1, Math.round(initialBounds.height));
    const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geometry = new THREE.PlaneGeometry(2, 2);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const diskNoise = createAccretionNoise();
    const gravity = coarsePointer ? createGravityTable(renderer, geometry) : null;
    const uniforms = {
      uDiskNoise: { value: diskNoise },
      uGravity: { value: gravity?.texture ?? null },
      uEnergy: { value: new THREE.Vector2() },
      uResolution: { value: new THREE.Vector2(initialWidth, initialHeight) },
      uCosmicBeat: { value: 0 },
      uCloseDetail: { value: 0 },
      uMist: { value: 0 },
      uCometBeat: { value: 0 },
      uCometSeed: { value: Math.random() * 997 },
      uAltBeat: { value: 0 },
      uRealityMix: { value: 0 },
      uPortalReturning: { value: 0 },
      uAltDistance: { value: BOX_REALM_ENTRY.distance },
      uBoxTurn: { value: new THREE.Vector2(BOX_REALM_ENTRY.boxYaw, BOX_REALM_ENTRY.boxPitch) },
      uCameraPosition: { value: new THREE.Vector3(0.35, 1.05, 9.25) },
      uCameraForward: { value: new THREE.Vector3(0, -0.06, -1).normalize() },
      uCameraRight: { value: new THREE.Vector3(1, 0, 0) },
      uCameraUp: { value: new THREE.Vector3(0, 1, 0) },
      uMotion: { value: reducedMotion ? 0 : 1 },
      uMacroZoom: { value: 0 },
      uAscension: { value: 0 },
      uCloudRealm: { value: 0 },
      uMatrixDepth: { value: coarsePointer ? 2 : 3 },
      uPointerLens: { value: new THREE.Vector2() },
      uPointerPull: { value: 0 },
    };
    const display = createDisplay(renderer, uniforms.uResolution.value, coarsePointer);
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false,
      defines: gravity ? { RADIAL_GRAVITY: 1 } : {},
    });
    scene.add(new THREE.Mesh(geometry, material));
    const cosmicGuide = createCosmicGuide();
    cosmicGuide.resize(initialWidth, initialHeight);

    const position = uniforms.uCameraPosition.value;
    const forward = uniforms.uCameraForward.value;
    const right = uniforms.uCameraRight.value;
    const up = uniforms.uCameraUp.value;
    const boxTurn = uniforms.uBoxTurn.value;
    const keys = new Set<string>();
    const initialAzimuth = ENTRY_AZIMUTH;
    const initialElevation = 0.084;
    // Frame the rim and its surrounding stars on a tall phone at first entry.
    const entryRadius = (width: number, height: number) =>
      COSMIC_ENTRY_RADIUS * THREE.MathUtils.clamp(1.66 * height / width, 1, 3.45);
    let initialRadius = entryRadius(initialWidth, initialHeight);
    const cosmicMinRadius = 1.55;
    const cosmicMaxRadius = COSMIC_DETAIL_RADIUS * MATRIX_SCALE ** MATRIX_ZOOM_END;
    const alternateEntryDistance = BOX_REALM_ENTRY.distance;
    const alternateCrossDistance = INNER_RADIUS;
    const alternateMaxDistance = tidalDistance(TIDAL_ZOOM_END);
    const portalRoute = {
      // Keep the left key's sweep through the central boxes. As their outer
      // silhouette fills the view, add the up key's climb until the crossing.
      turnEndDistance: alternateCrossDistance,
      riseStartDistance: tidalDistance(6.8), riseFullDistance: tidalDistance(6.3),
      riseEaseOutDistance: tidalDistance(5), riseEndDistance: tidalDistance(4.6),
      sustainedRiseStartDistance: 180, sustainedRiseEndDistance: alternateCrossDistance,
    };
    let portalGuidance = createPortalGuidance(alternateEntryDistance, portalRoute);
    const portalTurn = { yaw: 0, pitch: 0 };
    const idleBpm = ANIMATION_BPM;
    const activeBpm = idleBpm / 1.13;
    let azimuth = initialAzimuth;
    let elevation = initialElevation;
    let radius = initialRadius;
    let targetAzimuth = azimuth;
    let targetElevation = elevation;
    let targetRadius = radius;
    let roll = 0, targetRoll = 0;
    let alternateDistance = alternateEntryDistance;
    let targetAlternateDistance = alternateDistance;
    let boxYaw = BOX_REALM_ENTRY.boxYaw;
    let boxPitch = BOX_REALM_ENTRY.boxPitch;
    let realityMix = 0;
    let realityPhase: 'cosmic' | 'entering' | 'alternate' | 'returning' | 'collapsing' | 'guide' = 'cosmic';
    let ascensionTime = 0;
    let suppressZoomUntilKeyUp = false;
    let entryResetApplied = false;
    let exitFrameReady = false;
    let destinationRequested = false;
    let frame = 0;
    let dragging = false;
    let hoverPull = 0;
    let canvasBounds = initialBounds;
    const hoverPoint = new THREE.Vector2();
    let lastPointerX = 0;
    let lastPointerY = 0;
    let pinchAnchor: { distance: number; target: number; alternate: boolean } | null = null;
    const touchPointers = new Map<number, { x: number; y: number }>();
    let visible = !document.hidden;
    let lastFrameTime = performance.now();
    let lastInteractionTime = -Infinity;
    let swayTime = 0;
    const mistEnabled = !reducedMotion && new URLSearchParams(window.location.search).get('mist') !== 'off';
    let mistTime = 0;
    const outerPass = spherePassRadius(COSMIC_DETAIL_RADIUS, MATRIX_SCALE);
    let closePass = closePassRadius(initialWidth, initialHeight);
    let cruise = createCruise(initialRadius, outerPass, closePass);
    let approach = false;
    let rideStart = alternateEntryDistance;
    let rideProgress = 0, rideFrom = 0;
    let exitMuted = false;
    const startPortalRide = () => {
      rideStart = alternateDistance;
      // Rejoining after steering keeps the remaining passage. Back and
      // manual approaches near the hole only need the tail of the track.
      if (!rideProgress || rideProgress >= 1) {
        rideProgress = THREE.MathUtils.clamp(Math.log(alternateEntryDistance / rideStart)
          / Math.log(alternateEntryDistance / alternateCrossDistance), 0, .99);
      }
      rideFrom = rideProgress;
      trackRef.current?.enterRed();
      if (visible) trackRef.current?.resumeRed(rideFrom);
      targetAlternateDistance = alternateDistance;
    };
    let held: FlightCommand | null = null;
    let heldTime = 0;
    let lastBeat: number | null = null;
    let lastLookInputTime = -Infinity;
    let nextNavigationTelemetry = 0;
    const navigationKeys = new Set(['a', 'd', 'w', 's', 'q', 'e', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'r']);

    const setApproach = (value: boolean) => {
      if (approach === value) return;
      if (realityPhase === 'alternate') {
        if (value) startPortalRide();
        else {
          targetAlternateDistance = alternateDistance;
          trackRef.current?.holdRed();
        }
      }
      approach = value;
      setEntering(value);
    };
    const markInteraction = () => {
      lastInteractionTime = performance.now();
      setApproach(false);
    };

    const nudge = (command: FlightCommand, seconds: number) => {
      if (command === 'out') {
        if (realityPhase === 'cosmic') targetRadius *= Math.exp(seconds * 1.18);
        else targetAlternateDistance *= Math.exp(seconds * 1.12);
      } else {
        lastLookInputTime = performance.now();
        if (command === 'left') targetAzimuth -= seconds * PORTAL_LOOK_RATE;
        if (command === 'right') targetAzimuth += seconds * PORTAL_LOOK_RATE;
        if (command === 'up') targetElevation += seconds * PORTAL_PITCH_RATE;
        if (command === 'down') targetElevation -= seconds * PORTAL_PITCH_RATE;
      }
    };
    flight.current = (command, phase) => {
      if (realityPhase === 'entering' && command === 'enter') {
        if (phase === 'end' || phase === 'tap') setApproach(!approach);
        return;
      }
      if (realityPhase !== 'cosmic' && realityPhase !== 'alternate') return;
      if (phase === 'end' || phase === 'tap') unlockSound();
      if (command === 'enter') {
        if (phase === 'end' || phase === 'tap') {
          lastInteractionTime = performance.now();
          setApproach(!approach);
        }
        return;
      }
      markInteraction();
      const minTravel = command === 'out' ? 0.28 : 0.18;
      if (phase === 'tap') nudge(command, minTravel);
      else if (phase === 'start') {
        held = command;
        heldTime = 0;
      } else if (held === command) {
        if (phase === 'end') nudge(command, Math.max(0, minTravel - heldTime));
        held = null;
      }
    };
    const updateBasis = () => {
      const physicalRadius = Math.min(radius, COSMIC_DETAIL_RADIUS);
      uniforms.uMacroZoom.value = Math.max(0, Math.log(radius / COSMIC_DETAIL_RADIUS) / Math.log(MATRIX_SCALE));
      const diskView = (1 - THREE.MathUtils.smoothstep(uniforms.uMacroZoom.value, 0.82, 1.35))
        * (1 - THREE.MathUtils.smoothstep(realityMix, 0, 0.30));
      const sway = Math.sin(swayTime * 0.31) * diskView;
      const lift = Math.sin(swayTime * 0.43) * diskView;
      const viewElevation = elevation + lift * 0.009;
      const horizontalRadius = Math.cos(viewElevation) * physicalRadius;
      position.set(
        Math.sin(azimuth) * horizontalRadius,
        Math.sin(viewElevation) * physicalRadius,
        Math.cos(azimuth) * horizontalRadius,
      );
      forward.copy(position).multiplyScalar(-1).normalize();
      right.set(Math.cos(azimuth), 0, -Math.sin(azimuth)).normalize();
      up.crossVectors(right, forward).normalize();
      const bank = roll + sway * 0.014 - 0.18
        * (1 - THREE.MathUtils.smoothstep(realityMix, 0, 0.30))
        * (1 - THREE.MathUtils.smoothstep(uniforms.uMacroZoom.value, 1.5, 2.5));
      up.multiplyScalar(Math.cos(bank)).addScaledVector(right, -Math.sin(bank));
      right.crossVectors(forward, up).normalize();
      position.addScaledVector(right, sway * 0.0045 * physicalRadius);
      position.addScaledVector(up, lift * physicalRadius * 0.003);
    };

    const applyAlternateEntryPose = () => {
      roll = targetRoll = 0;
      azimuth = targetAzimuth = BOX_REALM_ENTRY.azimuth;
      elevation = targetElevation = BOX_REALM_ENTRY.elevation;
      rideProgress = 0;
      alternateDistance = targetAlternateDistance = alternateEntryDistance;
      boxYaw = BOX_REALM_ENTRY.boxYaw;
      boxPitch = BOX_REALM_ENTRY.boxPitch;
      boxTurn.set(boxYaw, boxPitch);
      portalGuidance = createPortalGuidance(alternateEntryDistance, portalRoute);
      updateBasis();
    };

    const clearHover = () => { hoverPull = 0; };
    const onHoverMove = (event: PointerEvent) => {
      if (coarsePointer || reducedMotion || event.pointerType === 'touch') return;
      if (event.target !== canvas || dragging) {
        clearHover();
        return;
      }
      hoverPoint.set(
        (2 * (event.clientX - canvasBounds.left) - canvasBounds.width) / canvasBounds.height,
        1 - 2 * (event.clientY - canvasBounds.top) / canvasBounds.height,
      );
      hoverPull = 1 - THREE.MathUtils.smoothstep(hoverPoint.length(), 0.08, 0.68);
    };
    const onHoverOut = (event: PointerEvent) => {
      if (!event.relatedTarget) clearHover();
    };

    const opening = portalBackPose ? undefined : openingSwipe(canvas, () => {
      if (intent.current === 'waiting' || intent.current === 'auto') {
        void playSound('touch');
      }
    });
    const onCanvasPointerDown = (event: PointerEvent) => {
      if (realityPhase !== 'cosmic' && realityPhase !== 'alternate') return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.cancelable && !(event.pointerType === 'touch' && opening?.ownsTouch())) event.preventDefault();
      dragging = true;
      canvas.classList.add('pointer-orbit');
      canvas.focus({ preventScroll: true });
      // A tap can unlock audio. Only a drag or pinch takes over steering.
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      if (event.pointerType === 'touch') {
        touchPointers.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });
        if (touchPointers.size >= 2) {
          const points = [...touchPointers.values()];
          const distance = Math.hypot(
            points[0].x - points[1].x,
            points[0].y - points[1].y,
          );
          pinchAnchor = distance >= PINCH_MIN_DISTANCE ? {
            distance, target: realityPhase === 'alternate' ? targetAlternateDistance : targetRadius,
            alternate: realityPhase === 'alternate',
          } : null;
        }
      }
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture can be unavailable during an interrupted iOS gesture.
      }
    };

    const onCanvasPointerMove = (event: PointerEvent) => {
      if (!dragging || (event.pointerType === 'touch' && opening?.ownsTouch())) return;
      if (event.cancelable) event.preventDefault();
      if (realityPhase !== 'cosmic' && realityPhase !== 'alternate') {
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        if (touchPointers.has(event.pointerId)) {
          touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        }
        pinchAnchor = null;
        return;
      }

      if (event.pointerType === 'touch') {
        const previousPoint = touchPointers.get(event.pointerId);
        if (!previousPoint) return;
        touchPointers.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });

        if (touchPointers.size >= 2) {
          const points = [...touchPointers.values()];
          const pinchDistance = Math.hypot(
            points[0].x - points[1].x,
            points[0].y - points[1].y,
          );
          if (pinchDistance < PINCH_MIN_DISTANCE) return;
          if (!pinchAnchor) {
            pinchAnchor = { distance: pinchDistance,
              target: realityPhase === 'alternate' ? targetAlternateDistance : targetRadius,
              alternate: realityPhase === 'alternate' };
          }
          const requested = pinchZoomTarget(pinchAnchor.distance, pinchAnchor.target, pinchDistance,
            pinchAnchor.alternate ? 1 : COSMIC_ZOOM_GAIN);
          const next = THREE.MathUtils.clamp(requested,
            pinchAnchor.alternate ? alternateCrossDistance : cosmicMinRadius,
            pinchAnchor.alternate ? alternateMaxDistance : cosmicMaxRadius);
          if (pinchAnchor.alternate) targetAlternateDistance = next;
          else targetRadius = next;
          // Reverse immediately at an endpoint instead of retaining hidden
          // overshoot that makes a phone pinch feel stuck.
          if (next !== requested) pinchAnchor = { ...pinchAnchor, distance: pinchDistance, target: next };
          markInteraction();
          return;
        }

        const dx = event.clientX - previousPoint.x;
        const dy = event.clientY - previousPoint.y;
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        if (dx !== 0 || dy !== 0) { markInteraction(); lastLookInputTime = performance.now(); }
        targetAzimuth -= dx * 0.004;
        targetElevation -= dy * 0.004;
        return;
      }

      const dx = event.clientX - lastPointerX;
      const dy = event.clientY - lastPointerY;
      lastPointerX = event.clientX;
      lastPointerY = event.clientY;
      if (dx !== 0 || dy !== 0) { markInteraction(); lastLookInputTime = performance.now(); }
      targetAzimuth -= dx * MOUSE_DRAG_SENSITIVITY;
      targetElevation -= dy * MOUSE_DRAG_SENSITIVITY;
    };

    const onCanvasPointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        touchPointers.delete(event.pointerId);
        pinchAnchor = null;
        const remainingPoint = touchPointers.values().next().value;
        if (remainingPoint) {
          lastPointerX = remainingPoint.x;
          lastPointerY = remainingPoint.y;
        }
        dragging = touchPointers.size > 0;
      } else {
        dragging = false;
      }
      try {
        if (canvas.hasPointerCapture(event.pointerId)) {
          canvas.releasePointerCapture(event.pointerId);
        }
      } catch {
        // The browser may have already released the pointer.
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      canvas.classList.remove('pointer-orbit');
      const target = event.target as HTMLElement | null;
      if (realityPhase === 'guide') {
        if (target?.matches('input, textarea, select')) return;
        const key = event.key.toLowerCase();
        if (['a', 'd', 'arrowleft', 'arrowright'].includes(key)) {
          event.preventDefault();
          keys.add(key);
        }
        return;
      }
      if (realityPhase === 'entering' && event.key === 'Escape') setApproach(false);
      if (realityPhase !== 'cosmic' && realityPhase !== 'alternate') return;
      if (target?.closest('a, input, textarea, select, [contenteditable="true"]')) return;
      if (target?.closest('button') && !target.closest('.crystal-egg, .sound-control, .screen-toggle')) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      // A held key from the previous realm must be released before it can
      // move the next one. Fresh presses still work normally.
      if (event.repeat && !keys.has(key)) return;
      if (key === 'escape') {
        markInteraction();
        held = null;
        return;
      }
      if (!navigationKeys.has(key) && key !== 'shift') return;
      if (key.startsWith('arrow')) event.preventDefault();
      keys.add(key);
      if (navigationKeys.has(key)) {
        markInteraction();
        unlockSound();
      }
      if (key === 'r' && (realityPhase === 'cosmic' || realityPhase === 'alternate')) {
        if (realityPhase === 'alternate') {
          applyAlternateEntryPose();
        } else {
          cruise.interrupt();
          targetRoll = 0;
          targetAzimuth = initialAzimuth;
          targetElevation = initialElevation;
          targetRadius = initialRadius;
        }
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (keys.delete(key) && navigationKeys.has(key)) markInteraction();
      if (key === 'w') suppressZoomUntilKeyUp = false;
    };
    const onCosmicWheel = (event: WheelEvent) => {
      if (realityPhase !== 'cosmic' && realityPhase !== 'alternate') return;
      event.preventDefault();
      markInteraction();
      const units = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1;
      // Trackpads report a pinch as a series of small control-wheel deltas.
      const sensitivity = event.ctrlKey ? 0.005 : 0.0018;
      const travel = THREE.MathUtils.clamp(event.deltaY * units * sensitivity, -0.42, 0.42);
      if (realityPhase === 'cosmic') targetRadius *= Math.exp(travel * COSMIC_ZOOM_GAIN);
      else targetAlternateDistance *= Math.exp(travel);
    };
    const clearInput = () => {
      held = null;
      clearHover();
      guideSteerRef.current = 0;
      guideDragRef.current = null;
      keys.clear();
      touchPointers.clear();
      pinchAnchor = null;
      dragging = false;
      suppressZoomUntilKeyUp = false;
    };

    const onBlur = () => {
      clearInput();
      // Focus changes and the iPhone browser UI are not steering commands.
      if (realityPhase === 'cosmic') setApproach(false);
    };

    const enterRedRealm = (ride: boolean) => {
      clearInput();
      realityPhase = 'alternate';
      lastInteractionTime = performance.now();
      lastLookInputTime = -Infinity;
      // Both the tunnel and the guide arrive here. Browser Back deliberately
      // restores the last pose instead of sending the visitor forward again.
      trackRef.current?.enterRed();
      if (ride && approach) startPortalRide();
      else setApproach(ride);
      if(!ride)trackRef.current?.holdRed();
    };

    guideChoiceRef.current = (choice) => {
      if (realityPhase !== 'guide') return;
      onBlur();
      ascensionTime = 0;
      guideTurnRef.current = 0;
      guideSteerRef.current = 0;
      uniforms.uAscension.value = 0;
      uniforms.uCloudRealm.value = 0;
      radius = targetRadius = initialRadius;
      if (choice === 1) {
        realityMix = 1;
        applyAlternateEntryPose();
        enterRedRealm(true);
        setAlternateRealityActive(true);
      } else {
        realityPhase = 'cosmic';
        realityMix = 0;
        roll = targetRoll = 0;
        azimuth = targetAzimuth = initialAzimuth;
        elevation = targetElevation = initialElevation;
        rideProgress = 0;
        alternateDistance = targetAlternateDistance = alternateEntryDistance;
        boxYaw = BOX_REALM_ENTRY.boxYaw;
        boxPitch = BOX_REALM_ENTRY.boxPitch;
        boxTurn.set(boxYaw, boxPitch);
        setAlternateRealityActive(false);
        updateBasis();
      }
      uniforms.uRealityMix.value = realityMix;
      setGuideStage('hidden');
      setAscensionActive(false);
      if (choice !== 1) markInteraction();
      canvas.focus({ preventScroll: true });
    };
    const onResize = () => {
      const bounds = canvas.getBoundingClientRect();
      canvasBounds = bounds;
      const width = Math.max(1, Math.round(bounds.width));
      const height = Math.max(1, Math.round(bounds.height));
      const newRadius = entryRadius(width, height);
      const newClose = closePassRadius(width, height);
      if (newRadius !== initialRadius || newClose !== closePass) {
        // Preserve the relative zoom when the viewport changes shape.
        if (realityPhase === 'cosmic' && radius <= COSMIC_DETAIL_RADIUS && targetRadius <= COSMIC_DETAIL_RADIUS) {
          const resizeRadius = (r: number) => {
            if (r < closePass) return Math.max(cosmicMinRadius, r * newClose / closePass);
            const fraction = THREE.MathUtils.inverseLerp(closePass, initialRadius, r);
            return Math.min(COSMIC_DETAIL_RADIUS, THREE.MathUtils.lerp(newClose, newRadius, fraction));
          };
          radius = resizeRadius(radius);
          targetRadius = resizeRadius(targetRadius);
        }
        initialRadius = newRadius;
        closePass = newClose;
        cruise = createCruise(initialRadius, outerPass, closePass);
      }
      display.resize(width, height);
      cosmicGuide.resize(width, height);
    };
    const onVisibility = () => {
      visible = !document.hidden;
      if (realityPhase === 'alternate' && approach) {
        if (visible) trackRef.current?.resumeRed(rideProgress);
        else trackRef.current?.holdRed();
      }
      if (!visible) onBlur();
      if (visible) {
        lastFrameTime = performance.now();
        display.reset();
        lastInteractionTime = lastFrameTime;
      }
    };
    const restorePortalAfterExit = () => {
      clearInput();
      realityPhase = 'alternate';
      realityMix = 1;
      exitFrameReady = false;
      destinationRequested = false;
      // Back up past the opaque sphere so Back returns to a usable view.
      alternateDistance = targetAlternateDistance = alternateCrossDistance * 3;
      trackRef.current?.enterRed();
      trackRef.current?.holdRed();
      rideProgress = 0;
      portalGuidance.closestDistance = alternateCrossDistance;
      targetAzimuth = azimuth;
      targetElevation = elevation;
      updateBasis();
      uniforms.uRealityMix.value = realityMix;
      uniforms.uAltDistance.value = alternateDistance;
      shell?.style.removeProperty('--portal-exit-fade');
      lastFrameTime = performance.now();
      nextNavigationTelemetry = 0;
      markInteraction();
      if (visible) canvas.focus({ preventScroll: true });
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(render);
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      visible = !document.hidden;
      if (realityPhase === 'returning' && destinationRequested) restorePortalAfterExit();
    };

    updateBasis();
    const pointerListenerOptions: AddEventListenerOptions = { passive: false };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(canvas);
    document.addEventListener('pointermove', onHoverMove, { passive: true });
    document.addEventListener('pointerout', onHoverOut, { passive: true });
    canvas.addEventListener('pointerdown', onCanvasPointerDown, pointerListenerOptions);
    canvas.addEventListener('pointermove', onCanvasPointerMove, pointerListenerOptions);
    canvas.addEventListener('pointerup', onCanvasPointerUp, pointerListenerOptions);
    canvas.addEventListener('pointercancel', onCanvasPointerUp, pointerListenerOptions);
    canvas.addEventListener('lostpointercapture', onCanvasPointerUp, pointerListenerOptions);
    canvas.addEventListener('wheel', onCosmicWheel, { passive: false });
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    onResize();

    const render = (now: number) => {
      if (destinationRequested) return;
      frame = window.requestAnimationFrame(render);
      const delta = THREE.MathUtils.clamp((now - lastFrameTime) / 1000, 0, 0.06);
      lastFrameTime = now;
      if (!visible) return;
      display.measure(now);
      const hoverEnabled = realityPhase === 'cosmic' && !dragging && uniforms.uMacroZoom.value < 0.001;
      const hoverEase = 1.0 - Math.exp(-6.0 * delta);
      uniforms.uPointerPull.value += ((hoverEnabled ? hoverPull : 0) - uniforms.uPointerPull.value) * hoverEase;
      uniforms.uPointerLens.value.lerp(hoverPoint, hoverEase);

      const navigationActive = approach || held !== null || keys.has('a') || keys.has('d') || keys.has('w') || keys.has('s')
        || keys.has('q') || keys.has('e') || keys.has('arrowleft') || keys.has('arrowright')
        || keys.has('arrowup') || keys.has('arrowdown') || keys.has('r');
      const stableReality = realityPhase === 'cosmic' || realityPhase === 'alternate';
      if (realityPhase === 'guide') {
        const left = keys.has('a') || keys.has('arrowleft');
        const right = keys.has('d') || keys.has('arrowright');
        guideTurnRef.current += ((Number(right) - Number(left)) + guideSteerRef.current) * delta * 1.1;
      }
      const idle = stableReality && !reducedMotion && !dragging && !navigationActive && now - lastInteractionTime > 1200;
      if (idle && realityPhase === 'cosmic' && radius <= outerPass + 0.01) {
        // Pause in place as soon as a gesture begins. Ease back into the sway
        // around the visitor's chosen angle without moving their orbit target.
        swayTime += delta * THREE.MathUtils.smoothstep(now - lastInteractionTime, 1200, 2200);
      }
      const music = reducedMotion ? null : trackRef.current?.sample();
      const follow = (value: number, target: number, rate: number) =>
        value + (target - value) * (1 - Math.exp(-delta * rate));
      const energy = uniforms.uEnergy.value;
      energy.x = follow(energy.x, (music?.bass ?? 0) * 0.32, 1.8);
      energy.y = follow(energy.y, (music?.air ?? 0) * 0.28, 2.7);

      // Automatic flight only spends playing time. Without music the old
      // small, slow sway is the only camera animation. Manual navigation can
      // still cross the portal or travel beyond the first generation.
      if (music?.cruising && idle && realityPhase === 'cosmic'
        && targetRadius <= outerPass + 0.01 && targetRadius >= closePass - 0.001) {
        const pose = cruise.advance(music.beat, targetRadius, targetElevation, targetRoll);
        targetRoll = pose.roll;
        targetAzimuth += pose.yaw;
        targetElevation = pose.elevation;
        targetRadius = pose.radius;
      } else {
        cruise.interrupt();
        // A pause holds the view. Steering gently hands back a level camera.
        if (dragging || navigationActive) targetRoll = 0;
      }
      const cosmicBpm = idle ? idleBpm : activeBpm;
      const beatStep = music && lastBeat !== null
        ? THREE.MathUtils.clamp(music.beat - lastBeat, 0, 0.2)
        : delta * (music ? TRACK_BPM : cosmicBpm) / 60;
      lastBeat = music?.beat ?? null;
      uniforms.uCometBeat.value += (music ? beatStep : delta * ANIMATION_BPM / 60) * uniforms.uMotion.value;
      uniforms.uCosmicBeat.value += beatStep * uniforms.uMotion.value;
      uniforms.uAltBeat.value += delta * (ANIMATION_BPM / 120) * uniforms.uMotion.value;

      if (held && !stableReality) held = null;
      if (held && stableReality) {
        heldTime += delta;
        nudge(held, delta);
      }
      if (approach && stableReality) {
        if (realityPhase === 'cosmic') {
          const elapsed = Math.max(0, (now - lastInteractionTime) / 1000);
          const travel = delta * (0.32 + 0.68 * THREE.MathUtils.smoothstep(elapsed, 0, 0.9));
          targetRadius *= Math.exp(-travel * 0.84);
        } else {
          rideProgress = trackRef.current?.redProgress(delta)
            ?? Math.min(1, rideProgress + delta / RED_TRAVEL);
          targetAlternateDistance = redDistance(rideStart, rideFrom, rideProgress);
        }
      }
      const boost = keys.has('shift') ? 2.15 : 1;
      if (stableReality) {
        if (keys.has('a') || keys.has('arrowleft')) targetAzimuth -= delta * PORTAL_LOOK_RATE * boost;
        if (keys.has('d') || keys.has('arrowright')) targetAzimuth += delta * PORTAL_LOOK_RATE * boost;
        if (keys.has('q') || keys.has('arrowdown')) targetElevation -= delta * PORTAL_PITCH_RATE * boost;
        if (keys.has('e') || keys.has('arrowup')) targetElevation += delta * PORTAL_PITCH_RATE * boost;
      }

      const zoomIn = keys.has('w') && !keys.has('s') && !suppressZoomUntilKeyUp;
      const zoomOut = keys.has('s') && !keys.has('w');
      if (realityPhase === 'cosmic') {
        if (zoomIn) targetRadius *= Math.exp(-delta * 0.5 * boost * COSMIC_ZOOM_GAIN);
        if (zoomOut) targetRadius *= Math.exp(delta * 0.5 * boost * COSMIC_ZOOM_GAIN);
      } else if (realityPhase === 'alternate') {
        if (zoomIn) targetAlternateDistance *= Math.exp(-delta * PORTAL_FORWARD_LOG_RATE * boost);
        if (zoomOut) targetAlternateDistance *= Math.exp(delta * PORTAL_FORWARD_LOG_RATE * boost);
      }

      targetRadius = THREE.MathUtils.clamp(targetRadius, cosmicMinRadius, cosmicMaxRadius);
      targetAlternateDistance = THREE.MathUtils.clamp(targetAlternateDistance, alternateCrossDistance, alternateMaxDistance);
      targetAzimuth = Math.atan2(Math.sin(targetAzimuth), Math.cos(targetAzimuth));
      targetElevation = Math.atan2(Math.sin(targetElevation), Math.cos(targetElevation));

      const orbitEase = 1.0 - Math.exp(-(realityPhase === 'cosmic' ? 18 : 6.4) * delta);
      const zoomEase = 1.0 - Math.exp(-(realityPhase === 'cosmic' ? 12 : 5) * delta);
      const previousAzimuth = azimuth;
      const previousElevation = elevation;
      const previousAlternateDistance = alternateDistance;
      const angleDelta = Math.atan2(Math.sin(targetAzimuth - azimuth), Math.cos(targetAzimuth - azimuth));
      const elevationDelta = Math.atan2(
        Math.sin(targetElevation - elevation),
        Math.cos(targetElevation - elevation),
      );
      const rollDelta = Math.atan2(Math.sin(targetRoll - roll), Math.cos(targetRoll - roll));
      roll += THREE.MathUtils.clamp(rollDelta * orbitEase, -delta * 0.82, delta * 0.82);
      roll = Math.atan2(Math.sin(roll), Math.cos(roll));
      azimuth += angleDelta * orbitEase;
      elevation += elevationDelta * orbitEase;
      azimuth = Math.atan2(Math.sin(azimuth), Math.cos(azimuth));
      elevation = Math.atan2(Math.sin(elevation), Math.cos(elevation));
      if (radius > COSMIC_DETAIL_RADIUS || targetRadius > COSMIC_DETAIL_RADIUS) {
        radius = Math.exp(THREE.MathUtils.lerp(Math.log(radius), Math.log(targetRadius), zoomEase));
      } else {
        radius += (targetRadius - radius) * zoomEase;
      }
      if (approach && realityPhase === 'alternate') {
        alternateDistance = targetAlternateDistance;
      } else if (alternateDistance > alternateEntryDistance || targetAlternateDistance > alternateEntryDistance) {
        alternateDistance = Math.exp(THREE.MathUtils.lerp(
          Math.log(alternateDistance), Math.log(targetAlternateDistance), zoomEase,
        ));
      } else {
        alternateDistance += (targetAlternateDistance - alternateDistance) * zoomEase;
      }

      if (realityPhase === 'alternate') {
        advancePortalGuidance(portalGuidance, previousAlternateDistance, alternateDistance, portalTurn);
        if (approach) softenPortalTurn(portalTurn);
        const manualLook = keys.has('a') || keys.has('d') || keys.has('q') || keys.has('e')
          || keys.has('arrowleft') || keys.has('arrowright') || keys.has('arrowup') || keys.has('arrowdown')
          || now - lastLookInputTime < 600;
        if (!manualLook && !reducedMotion) {
          // Only actual inward travel spends the route's steering. The normal
          // orbit easing keeps keyboard, wheel and pinch movement equally calm.
          targetAzimuth += portalTurn.yaw;
          targetElevation += portalTurn.pitch;
        }
        const signedYaw = Math.atan2(
          Math.sin(azimuth - previousAzimuth),
          Math.cos(azimuth - previousAzimuth),
        );
        const signedPitch = Math.atan2(
          Math.sin(elevation - previousElevation),
          Math.cos(elevation - previousElevation),
        );
        const from = Math.min(previousAlternateDistance, BOX_REALM_NEAR_DISTANCE);
        const to = Math.min(alternateDistance, BOX_REALM_NEAR_DISTANCE);
        // Bound the spin where the big outer frames meet the inner room.
        const signedTravel = approach ? (reducedMotion ? 0 : Math.log(from / to)) : from - to;
        const roomMotion = uniforms.uMotion.value;
        boxYaw += signedYaw * 0.96 + signedTravel * 0.11 + delta * 0.16 * roomMotion;
        boxPitch += signedPitch * 0.84 + signedTravel * 0.045 + delta * 0.09 * roomMotion;
        // Twenty inner turns equal exactly twenty-seven outer turns, so
        // periodic reduction cannot snap either counter-rotating box.
        boxYaw %= Math.PI * 40;
        boxPitch %= Math.PI * 40;
        boxTurn.set(boxYaw, boxPitch);
      }
      updateBasis();

      if (realityPhase === 'cosmic' && uniforms.uMacroZoom.value >= ASCENSION_START) {
        realityPhase = 'collapsing';
        radius = targetRadius = COSMIC_DETAIL_RADIUS * MATRIX_SCALE ** ASCENSION_START;
        targetAzimuth = azimuth;
        targetElevation = elevation;
        onBlur();
        setAscensionActive(true);
        updateBasis();
      }

      if (realityPhase === 'collapsing') {
        // Accumulated visible time pauses naturally in background tabs.
        ascensionTime = Math.min(ASCENSION_DURATION, ascensionTime + delta);
        uniforms.uAscension.value = ascensionTime;
        if (ascensionTime >= ASCENSION_DURATION) {
          realityPhase = 'guide';
          uniforms.uCloudRealm.value = 1;
          setGuideStage('arrival');
        }
      }

      if (realityPhase === 'cosmic'
        && targetRadius <= cosmicMinRadius + 0.001
        && radius <= cosmicMinRadius + 0.025) {
        realityPhase = 'entering';
        entryResetApplied = false;
        setAlternateRealityActive(true);
        // Arm the ride on crossing, including wheel, pinch and W arrivals.
        // Stop or Escape during the tunnel can still opt out. With reduced
        // motion an explicit Enter continues forward without automatic turns.
        clearInput();
        if (!reducedMotion) setApproach(true);
      }

      if (realityPhase === 'alternate'
        && (!approach || rideProgress >= 1)
        && targetAlternateDistance <= alternateCrossDistance + 0.001
        && alternateDistance <= alternateCrossDistance + 0.018) {
        realityPhase = 'returning';
        exitMuted = intent.current === 'muted';
        trackRef.current?.finishRed();
        soundRequest.current++;
        suppressZoomUntilKeyUp = true;
        exitFrameReady = false;
        destinationRequested = false;
        markInteraction();
      }

      if (realityPhase === 'entering') {
        realityMix = Math.min(1, realityMix + delta / PORTAL_TRANSITION_SECONDS);
        const lead = PORTAL_TRANSITION_SECONDS - RED_ENTRY;
        if (realityMix * PORTAL_TRANSITION_SECONDS >= lead) {
          trackRef.current?.enterRed();
          const intro = trackRef.current?.entryTime();
          if (intro != null) realityMix = Math.min(1, (lead+intro)/PORTAL_TRANSITION_SECONDS);
        }
        if (!entryResetApplied && realityMix >= 0.5) {
          applyAlternateEntryPose();
          entryResetApplied = true;
        }
        if (realityMix >= 1) enterRedRealm(approach);
      } else if (realityPhase === 'returning' && !destinationRequested) {
        if (exitFrameReady) {
          destinationRequested = true;
          exitMuted = intent.current === 'muted';
          try {
            sessionStorage.setItem(PORTAL_ARRIVAL_KEY, String(Date.now()));
            if (exitMuted) sessionStorage.setItem('qua.portal-muted', String(Date.now()));
            else sessionStorage.removeItem('qua.portal-muted');
          } catch {
            // Navigation still works when browser storage is unavailable.
          }
          try {
            // Store the position on this entry for browsers that rebuild the page on Back.
            window.history.replaceState({ ...window.history.state, quaPortalExit: { azimuth, elevation, boxYaw, boxPitch } }, '');
          } catch {
            // A cached page can still restore its in-memory position.
          }
          try {
            void openHome(ORIGINAL_QUA_SITE_URL, () => {
              if (trackRef.current && !exitMuted) {
                const player = trackRef.current.detach();
                Object.assign(window, {quaArrivalPlayer: player});
                trackRef.current = null;
              }
              release();
            });
          } catch {
            restorePortalAfterExit();
          }
          return;
        } else {
          const elapsed = (1-realityMix)*PORTAL_RETURN_SECONDS+delta;
          const exit = trackRef.current?.exitTime(elapsed) ?? elapsed;
          realityMix = Math.max(0.5, 1-exit/PORTAL_RETURN_SECONDS);
          if (realityMix < 0.54) {
            const fade = 1 - THREE.MathUtils.smoothstep(realityMix, 0.5, 0.54);
            shell?.style.setProperty('--portal-exit-fade', String(fade));
          }
        }
      }

      // Use the same framing on portrait and landscape screens. A held
      // zoom gets one shimmer and must pull back before it can play again.
      // On ultrawide monitors the hot band fills the frame well before
      // the closest approach. Start bringing out its texture on the way in.
      const detailDistance = radius / Math.max(closePass, initialRadius * 0.25);
      uniforms.uCloseDetail.value = 1 - THREE.MathUtils.smoothstep(detailDistance, 1.95, 2.90);
      if (mistEnabled) {
        if (detailDistance > 2.44) mistTime = 0;
        if (detailDistance < 2.28) mistTime += delta;
        uniforms.uMist.value = (1 - THREE.MathUtils.smoothstep(detailDistance, 1.80, 2.28))
          * (1 - THREE.MathUtils.smoothstep(mistTime, 8.0, 9.2))
          * (1 - THREE.MathUtils.smoothstep(realityMix, 0, 0.15));
      }
      uniforms.uRealityMix.value = realityMix;
      uniforms.uPortalReturning.value = Number(realityPhase === 'returning');
      uniforms.uAltDistance.value = alternateDistance;
      if (now >= nextNavigationTelemetry) {
        canvas.dataset.realm = realityPhase;
        canvas.dataset.radius = radius.toFixed(3);
        canvas.dataset.realmDistance = alternateDistance.toFixed(2);
        canvas.dataset.realmAzimuth = azimuth.toFixed(4);
        canvas.dataset.realmElevation = elevation.toFixed(4);
        canvas.dataset.realmRoll = roll.toFixed(4);
        nextNavigationTelemetry = now + 125;
      }
      if (realityMix < 0.5 && uniforms.uMacroZoom.value < 1.1) {
        gravity?.update(position.length(), camera);
      }
      renderer.render(scene, camera);
      // Let the fully lit frame reach the browser before requesting navigation.
      if (realityPhase === 'returning' && realityMix === 0.5) exitFrameReady = true;
      if (realityPhase === 'guide' || (realityPhase === 'collapsing' && ascensionTime > 5.4)) {
        const opacity = THREE.MathUtils.smoothstep(ascensionTime, 5.4, ASCENSION_DURATION);
        cosmicGuide.update(uniforms.uAltBeat.value, opacity, reducedMotion, guideTurnRef.current);
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(cosmicGuide.scene, cosmicGuide.camera);
        renderer.autoClear = true;
      }
    };

    window.addEventListener('pageshow', onPageShow);
    if (portalBackPose) {
      ({ azimuth, elevation, boxYaw, boxPitch } = portalBackPose);
      boxTurn.set(boxYaw, boxPitch);
      restorePortalAfterExit();
    } else {
      frame = window.requestAnimationFrame(render);
    }

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('pageshow', onPageShow);
      shell?.style.removeProperty('--portal-exit-fade');
      document.removeEventListener('pointermove', onHoverMove);
      document.removeEventListener('pointerout', onHoverOut);
      canvas.removeEventListener('pointerdown', onCanvasPointerDown, pointerListenerOptions);
      canvas.removeEventListener('pointermove', onCanvasPointerMove, pointerListenerOptions);
      canvas.removeEventListener('pointerup', onCanvasPointerUp, pointerListenerOptions);
      canvas.removeEventListener('pointercancel', onCanvasPointerUp, pointerListenerOptions);
      canvas.removeEventListener('lostpointercapture', onCanvasPointerUp, pointerListenerOptions);
      canvas.removeEventListener('wheel', onCosmicWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      opening?.dispose();
      resizeObserver.disconnect();
      flight.current = null;
      guideChoiceRef.current = null;
      guideSteerRef.current = 0;
      cosmicGuide.dispose();
      gravity?.dispose();
      diskNoise.dispose();
      material.dispose();
      geometry.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <main className={`experience-shell${ascensionActive ? ' experience-shell--cloud' : ''}`}>
      <canvas
        ref={canvasRef}
        className="space-canvas"
        onPointerUp={event => { if (event.pointerType === 'mouse') unlockSound(); }}
        onClick={unlockSound}
        onTouchEnd={unlockSound}
        onBlur={event => event.currentTarget.classList.remove('pointer-orbit')}
        tabIndex={ascensionActive || !supported ? -1 : 0}
        aria-label={ascensionActive ? 'A white cloud realm with a golden pyramid and your luminous toroidal energy field in the foreground' : alternateRealityActive
          ? 'Interactive chrome portal realm floating above an ocean with a solid-black sphere'
          : 'Interactive three-dimensional view of a black hole and accretion disk'}
        aria-describedby={ascensionActive || !supported ? undefined : 'controls keyboard-controls'}
        aria-hidden={guideStage !== 'hidden' || !supported}
        style={ascensionActive ? { pointerEvents: 'none' } : undefined}
      />

      {supported && <FullscreenControl unlockSound={unlockSound} />}
      <div className="qua-signature">
        <a className="main-site-link" href={ORIGINAL_QUA_SITE_URL} aria-label="QUA main site" title="QUA main site">
          <VerticalQua />
          <span className="main-site-caption">Main site ↗</span>
        </a>
        {supported && (
          <button className="sound-control" type="button"
            aria-pressed={sound === 'on'}
            aria-label={sound === 'on' ? 'Pause music' : 'Play music'}
            onClick={() => sound === 'on' ? pauseSound() : void playSound('button')}>
            <svg width="20" height="18" viewBox="0 0 22 18" fill="none" aria-hidden="true">
              {[6, 12, 16, 9, 4].map((height, i) => (
                <path key={i} d={`M${2 + i * 4.5} ${9 - height / 2}v${height}`} />
              ))}
            </svg>
            {sound === 'retry' ? 'Retry' : sound === 'waiting' ? 'Sound' : sound === 'on' ? 'On' : 'Off'}
          </button>
        )}
      </div>
      {supported && !ascensionActive &&
        <CrystalEgg entering={entering} steer={(command, phase) => flight.current?.(command, phase)} />}

      {!supported && <div className="fallback" role="alert">This browser cannot render the live space.</div>}

      {supported && !ascensionActive && (
        <div className="orbit-hints">
          <p id="controls">
            <span className="orbit-hint-desktop">{alternateRealityActive && entering ? 'Drag to steer · Stop to pause' : 'Drag to orbit · Scroll to zoom'}</span>
            {!alternateRealityActive && <span className="orbit-hint-touch">Drag to orbit · Pinch to zoom</span>}
          </p>
          <p id="keyboard-controls">Arrow keys orbit · W / S zoom · R resets</p>
        </div>
      )}

      {guideStage !== 'hidden' && (
        <div
          className="guide-gesture-surface"
          aria-hidden="true"
          onPointerDown={(event) => {
            guideDragRef.current = { id: event.pointerId, x: event.clientX };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const drag = guideDragRef.current;
            if (!drag || drag.id !== event.pointerId) return;
            guideTurnRef.current += (event.clientX - drag.x) * 0.012;
            drag.x = event.clientX;
          }}
          onPointerUp={() => { guideDragRef.current = null; }}
          onPointerCancel={() => { guideDragRef.current = null; }}
        />
      )}
      {guideStage !== 'hidden' && (
        <section
          ref={guidePanelRef}
          className="cosmic-dialogue"
          role="dialog"
          aria-modal="false"
          aria-labelledby="guide-title"
          aria-describedby="guide-speech"
        >
          <span className="cosmic-dialogue__eyebrow">{GUIDE_DIALOGUE[guideStage].eyebrow}</span>
          <h1 id="guide-title">{GUIDE_DIALOGUE[guideStage].title}</h1>
          <p id="guide-speech" aria-live="polite">{GUIDE_DIALOGUE[guideStage].text}</p>
            <div className="cosmic-dialogue__choices">
              <button type="button" onClick={() => guideChoiceRef.current?.(0)}>
                <strong>0</strong><span>Begin again<small>Back among the stars</small></span>
              </button>
              <button type="button" onClick={() => guideChoiceRef.current?.(1)}>
                <strong>1</strong><span>A little further<small>Into the next world</small></span>
              </button>
            </div>
          <p className="guide-turn-hint">Drag or use ← → to turn your light.</p>
        </section>
      )}

      <p className="sr-only" role="status">
        {ascensionActive
          ? 'Beyond the last star. Meet the golden guide and choose a path.'
          : alternateRealityActive ? (entering
            ? 'Moving through the red frames toward the main site. Select Stop to pause.'
            : 'Portal realm active. Select Enter to continue toward the main site.') : ''}
      </p>
    </main>
  );
}
