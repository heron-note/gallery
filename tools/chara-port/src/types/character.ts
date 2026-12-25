export type GenderType = 'female' | 'male';
export type BodyType = 'standard' | 'chibi' | 'tall';

export type HairStyle =
  | 'short'
  | 'bob'
  | 'long'
  | 'himecut'
  | 'halfup'
  | 'ponytail'
  | 'sidepony'
  | 'twintails'
  | 'twinbraids'
  | 'drilltwins'
  | 'odango'
  | 'sidewave'
  | 'wolf'
  | 'slickback'
  | 'spiky';

export type BangsStyle = 'straight' | 'parted' | 'side' | 'center' | 'spiky' | 'arched' | 'sweptBack';

export type ExpressionType =
  | 'neutral'
  | 'smile'
  | 'happy'
  | 'cool'
  | 'surprised'
  | 'sad'
  | 'angry'
  | 'shy';

export type TopStyle =
  | 'none'
  | 'tshirt'
  | 'shirt'
  | 'sweater'
  | 'cardigan'
  | 'hoodie'
  | 'jacket'
  | 'blazer'
  | 'sailor'
  | 'maid'
  | 'kimono'
  | 'china'
  | 'armor'
  | 'tunic'
  | 'cloak'
  | 'dress';
export type BottomStyle =
  | 'none'
  | 'miniSkirt'
  | 'skirt'
  | 'frillSkirt'
  | 'slitSkirt'
  | 'kneeSocksSkirt'
  | 'longSkirt'
  | 'hakama'
  | 'pants'
  | 'widePants'
  | 'cargoPants'
  | 'joggers'
  | 'halfPants'
  | 'shorts';
export type ShoeStyle = 'barefoot' | 'sneakers' | 'boots' | 'loafers' | 'heels' | 'geta';

export type GlassesStyle = 'none' | 'round' | 'square' | 'halfRim' | 'sunglasses' | 'monocle';
export type EarringStyle = 'none' | 'stud' | 'hoop' | 'drop';
export type HeadAccessoryStyle =
  | 'none'
  | 'headphones'
  | 'catEars'
  | 'ribbon'
  | 'witchHat'
  | 'crown'
  | 'beret'
  | 'maidBrim';
export type HairTieStyle = 'band' | 'ribbon' | 'scrunchie' | 'none';
export type FacialHairStyle = 'none' | 'stubble' | 'mustache' | 'goatee' | 'fullBeard' | 'sageBeard';
export type BodyAccessoryStyle =
  | 'none'
  | 'travelerBag'
  | 'adventurerGear'
  | 'pouchBelt'
  | 'cape'
  | 'scarf'
  | 'angelWings';
export type OutfitPattern = 'none' | 'stars';

export type PoseType = 'idle' | 'apose' | 'tpose' | 'wave' | 'hero' | 'joy';
export type ShadingMode = 'stylized' | 'toon';
export type StudioTheme = 'dark' | 'light' | 'sunset' | 'cyber';
export type CameraPreset = 'full' | 'bust' | 'face' | 'back';
export type ExportPoseMode = 'tpose' | 'apose' | 'current';

export interface ModelStats {
  meshCount: number;
  triangleCount: number;
  nodeNames: string[];
}

export interface CharacterParams {
  // Body
  gender: GenderType;
  bodyType: BodyType;
  height: number;
  headScale: number;
  shoulderWidth: number;
  chestSize: number;
  waistWidth: number;
  hipWidth: number;
  armThickness: number;
  legLength: number;
  legThickness: number;
  skinColor: string;

  // Face
  faceWidth: number;
  jawRoundness: number;
  eyeSize: number;
  eyeWidth: number;
  eyeAspect: number;
  eyeSpacing: number;
  eyeHeight: number;
  eyeTilt: number;
  irisSize: number;
  eyeColorLeft: string;
  eyeColorRight: string;
  heterochromia: boolean;
  eyebrowHeight: number;
  eyebrowTilt: number;
  eyebrowThickness: number;
  expression: ExpressionType;
  mouthSmile: number;
  lipColor: string;
  lipIntensity: number;
  blushIntensity: number;

  // Hair
  hairStyle: HairStyle;
  bangsStyle: BangsStyle;
  bangsLength: number;
  backHairLength: number;
  hairVolume: number;
  hairSpread: number;
  ahoge: boolean;
  hairColor: string;
  hairTipColor: string;
  hairUseGradient: boolean;
  hairGloss: number;

  // Outfit & Accessories
  topStyle: TopStyle;
  bottomStyle: BottomStyle;
  shoeStyle: ShoeStyle;
  topColor: string;
  topAccentColor: string;
  bottomColor: string;
  shoeColor: string;
  glasses: GlassesStyle;
  glassesColor: string;
  earrings: EarringStyle;
  earringColor: string;
  headAccessory: HeadAccessoryStyle;
  headAccessoryColor: string;
  hairTieStyle: HairTieStyle;
  hairTieColor: string;
  facialHair: FacialHairStyle;
  facialHairColor: string;
  bodyAccessory: BodyAccessoryStyle;
  bodyAccessoryColor: string;
  outfitPattern: OutfitPattern;
  accessoryColor: string;

  // Scene & Pose
  pose: PoseType;
  shading: ShadingMode;
  outline: boolean;
  studioTheme: StudioTheme;
  autoRotate: boolean;
  vtuberTrack: boolean;
  lipSyncTest: boolean;
}

export interface CharacterPreset {
  id: string;
  name: string;
  tag: string;
  swatch: string;
  params: CharacterParams;
}
