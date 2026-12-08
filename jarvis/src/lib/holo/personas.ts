export type PersonaGender = "female" | "male";

/**
 * A hologram face. Mouth coordinates are in texture UV space (v goes up),
 * measured on the source portrait, and drive the lip-sync warp.
 */
export interface HoloPersona {
  id: PersonaGender;
  texture: string;
  /** Centre of the closed mouth (the line between the lips). */
  mouth: [number, number];
  /** Half the mouth width. */
  mouthHalfWidth: number;
  /** Bottom of the chin: the jaw moves between the mouth line and here. */
  chinV: number;
}

export const PERSONAS: Record<PersonaGender, HoloPersona> = {
  female: {
    id: "female",
    texture: "/holo/female.webp",
    mouth: [0.484, 0.358],
    mouthHalfWidth: 0.085,
    chinV: 0.215,
  },
  male: {
    id: "male",
    texture: "/holo/male.webp",
    mouth: [0.494, 0.418],
    mouthHalfWidth: 0.085,
    chinV: 0.215,
  },
};
