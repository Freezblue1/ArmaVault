/** Annotation shapes, in pixel coordinates of the upright original image (Phase 5 design §7.1). */

export type AnnotationColor = 'gunmetal' | 'alert' | 'olive' | 'signal' | 'white';
export type StrokeWidth = 2 | 4 | 6;
export type LabelSize = 'small' | 'medium' | 'large';
export type Point = { x: number; y: number };

/** Free text, or a value read live from the card (`path` like `max_speed` or `armor.thickness` + `rowKey`). */
export type LabelText = { kind: 'free'; text: string } | { kind: 'linked'; path: string; rowKey?: string; prefix?: string };

export type AnnotationShape =
  | { id: string; type: 'label'; x: number; y: number; text: LabelText; color: AnnotationColor; size: LabelSize }
  | { id: string; type: 'arrow'; from: Point; to: Point; color: AnnotationColor; width: StrokeWidth }
  | {
      id: string; type: 'zone'; rect: { x: number; y: number; w: number; h: number } | null; points: Point[] | null;
      label?: LabelText; color: AnnotationColor;
    }
  | { id: string; type: 'number'; x: number; y: number; n: number; color: AnnotationColor };
