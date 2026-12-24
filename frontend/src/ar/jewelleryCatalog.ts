export interface ARJewelleryItem {
  id: number;
  name: string;
  category: "earrings" | "necklaces";
  description: string;
  price: string;
  material: string;
  purity: string;
  weight: string;
  image_url: string;
  ar_asset_url: string;
  anchor_type: "ear" | "neck";
  scale: number;
  offset_x: number;
  offset_y: number;
  rotation_enabled: boolean;
}

const makeItem = (
  id: number,
  name: string,
  category: "earrings" | "necklaces",
  description: string,
  asset: string,
  priceInr: number,
  material: string,
  purity: string,
  weight: number,
  anchor: "ear" | "neck",
  scale: number,
  offsetY: number
): ARJewelleryItem => {
  const assetPath =
    category === "earrings"
      ? `/assets/jewellery/earrings/${asset}`
      : `/assets/jewellery/necklaces/${asset}`;

  return {
    id,
    name,
    category,
    description,
    price: `₹${priceInr.toLocaleString("en-IN")}`,
    material,
    purity,
    weight: `${weight} g`,
    image_url: assetPath,
    ar_asset_url: assetPath,
    anchor_type: anchor,
    scale,
    offset_x: 0,
    offset_y: offsetY,
    rotation_enabled: true,
  };
};

export const AR_EARRINGS: ARJewelleryItem[] = [
  makeItem(
    1,
    "Ruby Floral Jhumka",
    "earrings",
    "Floral jhumka featuring ruby stones with intricate detailing.",
    "earring-1.png",
    58000,
    "Ruby",
    "22K Gold",
    8.2,
    "ear",
    1.0,
    5
  ),
  makeItem(
    2,
    "Diamond Halo Earring",
    "earrings",
    "Halo-style earring featuring a central diamond surrounded by smaller stones.",
    "earring2.png",
    85000,
    "Diamond",
    "18K Gold",
    9.1,
    "ear",
    1.05,
    6
  ),
  makeItem(
    3,
    "Pearl Drop Earring",
    "earrings",
    "Elegant earring featuring a pearl drop with a refined oval design.",
    "earring3.png",
    42000,
    "Pearl",
    "18K Gold",
    4.8,
    "ear",
    0.9,
    3
  ),
  makeItem(
    4,
    "Star Chain Earring",
    "earrings",
    "Star-shaped earring with a delicate hanging chain design.",
    "earring4.png",
    36000,
    "Gold",
    "22K Gold",
    7.4,
    "ear",
    0.95,
    5
  ),
];

export const AR_NECKLACES: ARJewelleryItem[] = [
  makeItem(
    5,
    "Diamond Temple Necklace",
    "necklaces",
    "Traditional temple necklace featuring diamond stones and intricate detailing.",
    "necklace1.png",
    185000,
    "Diamond",
    "22K Gold",
    24.5,
    "neck",
    0.95,
    0
  ),
  makeItem(
    6,
    "Heart Pendant Necklace",
    "necklaces",
    "Elegant necklace featuring a heart-shaped pendant on a delicate chain.",
    "necklace2.png",
    95000,
    "Gold",
    "18K Gold",
    29.0,
    "neck",
    1.42,
    18
  ),
  makeItem(
    7,
    "Pearl Necklace",
    "necklaces",
    "Classic necklace featuring a strand of elegant white pearls.",
    "necklace4.png",
    125000,
    "Pearl",
    "22K Gold",
    15.5,
    "neck",
    1.28,
    12
  ),
];
