import { HTTPError } from 'nitro';

import type { ParsedPosition, ParsedSize } from './validation';
import {
  computeBoundsFromPoints,
  fitBoundsToViewport,
  type CameraState,
  type Padding,
} from './viewport';

export interface ValidationIssue {
  path: (string | number)[];
  message: string;
}

export function createValidationError(issues: ValidationIssue[]): HTTPError {
  return new HTTPError({
    status: 400,
    statusText: 'Validation failed',
    message: 'Validation failed',
    data: {
      issues,
      message: 'Validation failed',
    },
  });
}

export function validationError(path: (string | number)[], message: string): HTTPError {
  return createValidationError([{ path, message }]);
}

export function resolveCamera(
  position: ParsedPosition,
  size: ParsedSize,
  padding: Padding,
  overlayPoints: readonly (readonly [number, number])[],
): CameraState {
  if (position.mode === 'center') {
    return {
      lon: position.lon,
      lat: position.lat,
      zoom: position.zoom,
      bearing: position.bearing,
      pitch: position.pitch,
    };
  }

  if (padding.left + padding.right >= size.width || padding.top + padding.bottom >= size.height) {
    throw validationError(
      ['padding'],
      `padding (${padding.top},${padding.right},${padding.bottom},${padding.left}) must be smaller than image dimensions (${size.width}x${size.height})`,
    );
  }

  if (position.mode === 'bbox') {
    return fitBoundsToViewport({
      bounds: position,
      width: size.width,
      height: size.height,
      padding,
    });
  }

  const bounds = computeBoundsFromPoints(overlayPoints);
  if (!bounds) {
    throw validationError(
      ['position'],
      'position "auto" requires at least one overlay (marker, path, or geojson)',
    );
  }

  return fitBoundsToViewport({
    bounds,
    width: size.width,
    height: size.height,
    padding,
  });
}
