export type NecklaceId =
  | "diamond-solitaire-pendant"
  | "emerald-halo-necklace"
  | "pearl-strand"
  | "tennis-collar"
  | "heritage-kundan";

export interface NecklaceSpec {
  id: NecklaceId;
  name: string;
  collection: string;
  price: string;
  metal: string;
  stone: string;
  weight: string;
  dimensions: string;
  description: string;
  /** Scale relative to detected face/jaw width */
  faceWidthScale: number;
  /** Vertical drop below chin in face-height units */
  chinDropRatio: number;
  /** Offscreen camera framing zoom for carousel thumbnail */
  thumbZoom: number;
  thumbOffsetY: number;
  /** Real studio product photograph */
  photoUrl?: string;
}

export const NECKLACE_CATALOG: NecklaceSpec[] = [
  {
    id: "diamond-solitaire-pendant",
    name: "Celeste Solitaire Pendant",
    collection: "Everyday Fine",
    price: "$1,480",
    metal: "18k Yellow Gold",
    stone: "Round Brilliant Lab Diamond (1.2 ct)",
    weight: "4.6 g",
    dimensions: "42 cm chain · 7.5 mm pendant",
    description:
      "A fine 18k yellow gold box chain suspending a four-prong faceted brilliant-cut diamond that catches studio light at the collarbone.",
    faceWidthScale: 0.72,
    chinDropRatio: 0.34,
    thumbZoom: 1.05,
    thumbOffsetY: 0.12,
    photoUrl: "/jewellery/drive/BWP1.png",
  },
  {
    id: "emerald-halo-necklace",
    name: "Vermeil Emerald Halo",
    collection: "Atelier Heritage",
    price: "$2,150",
    metal: "18k Yellow Gold",
    stone: "Colombian Emerald & Pavé Diamond Halo",
    weight: "6.4 g",
    dimensions: "44 cm chain · 18 mm drop",
    description:
      "Luminous pear-cut emerald framed by sixteen micro-pavé brilliant diamonds suspended from a sculpted 18k gold bail.",
    faceWidthScale: 0.74,
    chinDropRatio: 0.35,
    thumbZoom: 1.02,
    thumbOffsetY: 0.14,
    photoUrl: "/jewellery/drive/BWN3.png",
  },
  {
    id: "pearl-strand",
    name: "Lumière Pearl Strand",
    collection: "Signature Bridal",
    price: "$1,290",
    metal: "18k Yellow Gold Clasp",
    stone: "Graduated Freshwater Pearls",
    weight: "24.0 g",
    dimensions: "40 cm princess length",
    description:
      "Hand-knotted iridescent freshwater pearls graduated toward the center for a luminous, sculpted collarbone drape.",
    faceWidthScale: 0.70,
    chinDropRatio: 0.30,
    thumbZoom: 1.08,
    thumbOffsetY: 0.08,
    photoUrl: "/jewellery/drive/BWN4.png",
  },
  {
    id: "tennis-collar",
    name: "Aurelia Diamond Tennis Collar",
    collection: "High Jewellery",
    price: "$4,850",
    metal: "Platinum 950",
    stone: "41 Graduated Brilliant Diamonds (6.5 ct tw)",
    weight: "18.2 g",
    dimensions: "41 cm articulated collar",
    description:
      "Continuous articulated platinum links set with graduated faceted brilliant diamonds for uninterrupted fire across the neckline.",
    faceWidthScale: 0.73,
    chinDropRatio: 0.32,
    thumbZoom: 1.06,
    thumbOffsetY: 0.10,
    photoUrl: "/jewellery/drive/AMC-N-2.png",
  },
  {
    id: "heritage-kundan",
    name: "Maharani Heritage Statement",
    collection: "Royal Archive",
    price: "$3,600",
    metal: "22k Gold Vermeil",
    stone: "Polki & Uncut Stone Setting",
    weight: "42.5 g",
    dimensions: "Curved 2.5D Collar",
    description:
      "Intricately crafted heritage statement necklace contoured in 2.5D relief to follow the natural curve of the collarbone.",
    faceWidthScale: 0.82,
    chinDropRatio: 0.36,
    thumbZoom: 1.15,
    thumbOffsetY: 0.18,
    photoUrl: "/jewellery/drive/BWP14.png",
  },
];
