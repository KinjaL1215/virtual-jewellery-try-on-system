export type EarringId =
  | "pearl-drop"
  | "evil-eye-chandelier"
  | "emerald-halo"
  | "diamond-solitaire"
  | "twisted-hoop";

export interface EarringSpec {
  id: EarringId;
  name: string;
  collection: string;
  price: string;
  metal: string;
  stone: string;
  weight: string;
  dimensions: string;
  description: string;
  /** Scale relative to detected inter-temple face width */
  faceWidthScale: number;
  /** Fine vertical attachment adjustment in face-width units (+ = down) */
  dropOffsetY: number;
  /** Fine outward attachment adjustment from ear edge in face-width units */
  outwardOffsetX: number;
  /** Whether the earring body articulates with gravity pendulum physics */
  hasPendulum: boolean;
  /** Stiffness & damping for primary dangle pendulum */
  pendulumStiffness: number;
  pendulumDamping: number;
  /** Sensitivity to linear head acceleration */
  swingGain: number;
  /** Maximum swing angle in radians */
  maxSwingRad: number;
  /** Offscreen camera framing zoom for the circular thumbnail */
  thumbZoom: number;
  thumbOffsetY: number;
  /** Pair horizontal spacing in thumbnail */
  thumbPairGap: number;
  /** Real studio product photograph */
  photoUrl?: string;
}

export const EARRING_CATALOG: EarringSpec[] = [
  {
    id: "pearl-drop",
    name: "Lumière Pearl Drop Huggies",
    collection: "Signature Bridal",
    price: "$285",
    metal: "18k Yellow Gold Vermeil",
    stone: "Freshwater Pearl & Pavé CZ",
    weight: "3.4 g (pair)",
    dimensions: "32 mm drop × 11 mm width",
    description:
      "Hinged 18k gold huggie hoops carrying a suspended pear-shaped halo of hand-set brilliant stones framing a luminous freshwater pearl.",
    faceWidthScale: 0.145,
    dropOffsetY: -0.008,
    outwardOffsetX: 0.012,
    hasPendulum: true,
    pendulumStiffness: 42,
    pendulumDamping: 5.4,
    swingGain: 0.045,
    maxSwingRad: 0.58,
    thumbZoom: 1.0,
    thumbOffsetY: -0.58,
    thumbPairGap: 0.52,
    photoUrl: "/jewellery/drive/BWE13.png",
  },
  {
    id: "evil-eye-chandelier",
    name: "Aurelia Evil-Eye Chandeliers",
    collection: "Bohemian Luxe",
    price: "$340",
    metal: "18k Gold Plated Brass",
    stone: "Midnight Enamel, White Crystal & Gold Bars",
    weight: "6.8 g (pair)",
    dimensions: "68 mm drop × 21 mm width",
    description:
      "Statement fishhook chandeliers sculpted with an ornate open teardrop frame, deep navy evil-eye centerpiece, and three articulated cascading drops that move gracefully with every turn.",
    faceWidthScale: 0.195,
    dropOffsetY: -0.004,
    outwardOffsetX: 0.016,
    hasPendulum: true,
    pendulumStiffness: 24,
    pendulumDamping: 3.6,
    swingGain: 0.072,
    maxSwingRad: 0.72,
    thumbZoom: 0.96,
    thumbOffsetY: -1.16,
    thumbPairGap: 0.66,
    photoUrl: "/jewellery/drive/BWE35.png",
  },
  {
    id: "emerald-halo",
    name: "Vermeil Emerald Halo Drops",
    collection: "Atelier Heritage",
    price: "$315",
    metal: "18k Yellow Gold",
    stone: "Olive Tourmaline & White Diamond Halo",
    weight: "4.1 g (pair)",
    dimensions: "26 mm drop × 14 mm width",
    description:
      "Luminous olive-emerald pear cabochons nestled inside a scalloped marquise leaf halo of glittering pavé crystals suspended from delicate gold huggies.",
    faceWidthScale: 0.145,
    dropOffsetY: -0.006,
    outwardOffsetX: 0.012,
    hasPendulum: true,
    pendulumStiffness: 46,
    pendulumDamping: 5.8,
    swingGain: 0.042,
    maxSwingRad: 0.5,
    thumbZoom: 1.05,
    thumbOffsetY: -0.52,
    thumbPairGap: 0.54,
    photoUrl: "/jewellery/drive/BWE25.png",
  },
  {
    id: "diamond-solitaire",
    name: "Celeste Solitaire Studs",
    collection: "Everyday Fine",
    price: "$420",
    metal: "18k Yellow Gold",
    stone: "Round Brilliant Lab Diamond (1.4 ct tw)",
    weight: "1.8 g (pair)",
    dimensions: "6.8 mm diameter",
    description:
      "Timeless four-prong basket settings crafted to maximize light return and sparkle from every angle.",
    faceWidthScale: 0.128,
    dropOffsetY: -0.006,
    outwardOffsetX: 0.01,
    hasPendulum: false,
    pendulumStiffness: 80,
    pendulumDamping: 12,
    swingGain: 0.0,
    maxSwingRad: 0.0,
    thumbZoom: 1.15,
    thumbOffsetY: -0.06,
    thumbPairGap: 0.48,
    photoUrl: "/jewellery/drive/BWE12.png",
  },
  {
    id: "twisted-hoop",
    name: "Soleil Twisted Gold Hoops",
    collection: "Sculpted Gold",
    price: "$245",
    metal: "18k Yellow Gold Vermeil",
    stone: "High-Polish Rope Texture",
    weight: "4.9 g (pair)",
    dimensions: "28 mm outer diameter",
    description:
      "Lightweight hollow-formed rope hoops engineered with mirror-bright twists that catch ambient highlights as you move.",
    faceWidthScale: 0.155,
    dropOffsetY: -0.005,
    outwardOffsetX: 0.012,
    hasPendulum: true,
    pendulumStiffness: 65,
    pendulumDamping: 7.5,
    swingGain: 0.032,
    maxSwingRad: 0.34,
    thumbZoom: 0.98,
    thumbOffsetY: -0.45,
    thumbPairGap: 0.56,
    photoUrl: "/jewellery/drive/BWE40.png",
  },
];
