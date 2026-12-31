/**
 * Design kit: ready-made interactive section types. People pick one, add an image and
 * their text, and Imagio fills a fixed, tested layout. The result is a normal scene,
 * so the visual editor, chat changes, review and templates all work on it.
 */
export interface DiagramBox {
  id: string;
  name: string;
  text: string;
  /** Ids of the boxes this one feeds into. */
  to: string[];
}

export interface DiagramStage {
  id: string;
  /** Label above the stage, e.g. "Foundations". */
  top: string;
  /** Label below the stage, e.g. "IP". */
  bottom: string;
  boxes: DiagramBox[];
}

export interface Diagram {
  heading: string;
  intro: string;
  stages: DiagramStage[];
}

export const MAX_STAGES = 6;
export const MAX_BOXES = 6;
