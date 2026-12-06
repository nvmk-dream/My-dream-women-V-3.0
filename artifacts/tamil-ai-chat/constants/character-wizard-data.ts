export type WizardGender = 'female' | 'male' | 'trans';
export type WizardStyle = 'realistic' | 'anime';
export type WizardLanguage = 'tanglish' | 'tamil' | 'english';

export type ImageChipOption = {
  id: string;
  label: string;
  prompt: string;
  imageKey: 'realistic' | 'anime' | 'aiChar' | 'aiGirls';
  tint: string;
  isCustom?: boolean;
};

export type ColorSwatchOption = {
  id: string;
  label: string;
  color: string;
  prompt: string;
  ringColor?: string;
};

export type DetailCategoryKey =
  | 'voice'
  | 'personality'
  | 'occupation'
  | 'relationship'
  | 'hobby'
  | 'vibe';

export type DetailCategoryMeta = {
  key: DetailCategoryKey;
  title: string;
  subtitle: string;
  icon: string;
  accent: string;
  options: { id: string; label: string; emoji: string; prompt: string }[];
};

export const WIZARD_IMAGES = {
  realistic: require('../assets/images/wizard_realistic.jpg'),
  anime: require('../assets/images/wizard_anime.jpg'),
  aiChar: require('../assets/images/home_card_ai_characters.png'),
  aiGirls: require('../assets/images/cloud_cat_ai_girls.png'),
};

export const GENDER_OPTIONS: { id: WizardGender; label: string; icon: string }[] = [
  { id: 'female', label: 'Female', icon: 'female' },
  { id: 'male', label: 'Male', icon: 'male' },
  { id: 'trans', label: 'Trans', icon: 'male-female' },
];

export const STYLE_OPTIONS: {
  id: WizardStyle;
  label: string;
  tagline: string;
  imageKey: 'realistic' | 'anime';
  prompt: string;
}[] = [
  {
    id: 'realistic',
    label: 'REALISTIC',
    tagline: 'Ultra-detailed DSLR portrait',
    imageKey: 'realistic',
    prompt: 'photorealistic DSLR portrait, natural skin texture, cinematic soft bokeh lighting, 85mm lens',
  },
  {
    id: 'anime',
    label: 'ANIME',
    tagline: 'Vibrant stylized illustration',
    imageKey: 'anime',
    prompt: 'high quality modern anime illustration, expressive eyes, luminous lighting, detailed shading',
  },
];

export const ETHNICITY_OPTIONS: ImageChipOption[] = [
  { id: 'tamil', label: 'TAMIL', prompt: 'Tamil South Indian', imageKey: 'realistic', tint: 'rgba(236, 72, 153, 0.14)' },
  { id: 'south_indian', label: 'SOUTH INDIAN', prompt: 'South Indian', imageKey: 'aiGirls', tint: 'rgba(244, 114, 182, 0.16)' },
  { id: 'indian', label: 'INDIAN', prompt: 'Indian', imageKey: 'realistic', tint: 'rgba(245, 158, 11, 0.15)' },
  { id: 'asian', label: 'ASIAN', prompt: 'East Asian', imageKey: 'aiChar', tint: 'rgba(56, 189, 248, 0.16)' },
  { id: 'japanese', label: 'JAPANESE', prompt: 'Japanese', imageKey: 'anime', tint: 'rgba(251, 113, 133, 0.14)' },
  { id: 'korean', label: 'KOREAN', prompt: 'Korean', imageKey: 'aiChar', tint: 'rgba(167, 139, 250, 0.18)' },
  { id: 'latina', label: 'LATINA', prompt: 'Latina', imageKey: 'realistic', tint: 'rgba(249, 115, 22, 0.18)' },
  { id: 'arab', label: 'ARAB', prompt: 'Middle Eastern Arab', imageKey: 'aiGirls', tint: 'rgba(217, 119, 6, 0.20)' },
  { id: 'white', label: 'WHITE', prompt: 'Caucasian European', imageKey: 'aiChar', tint: 'rgba(147, 197, 253, 0.14)' },
  { id: 'black', label: 'BLACK', prompt: 'Black African', imageKey: 'realistic', tint: 'rgba(92, 51, 23, 0.30)' },
  { id: 'elf', label: 'ELF', prompt: 'fantasy Elf with graceful pointed ears', imageKey: 'anime', tint: 'rgba(52, 211, 153, 0.18)' },
  { id: 'angel', label: 'ANGEL', prompt: 'celestial Angel with soft glowing halo aura', imageKey: 'anime', tint: 'rgba(253, 224, 71, 0.16)' },
  { id: 'demon', label: 'DEMON', prompt: 'stylish fantasy dark-aesthetic demoness', imageKey: 'anime', tint: 'rgba(220, 38, 38, 0.22)' },
  { id: 'alien', label: 'ALIEN', prompt: 'sci-fi ethereal alien beauty', imageKey: 'aiChar', tint: 'rgba(139, 92, 246, 0.26)' },
  { id: 'custom', label: 'CUSTOM', prompt: '', imageKey: 'aiGirls', tint: 'rgba(255, 59, 154, 0.24)', isCustom: true },
];

export const SKIN_TONE_OPTIONS: ColorSwatchOption[] = [
  { id: 'porcelain', label: 'Fair', color: '#FBE3D3', prompt: 'fair porcelain skin' },
  { id: 'ivory', label: 'Ivory', color: '#F3CFAF', prompt: 'warm ivory skin' },
  { id: 'wheatish', label: 'Wheatish', color: '#E2B184', prompt: 'natural wheatish skin' },
  { id: 'golden', label: 'Golden', color: '#D19A66', prompt: 'warm golden tan skin' },
  { id: 'olive', label: 'Olive', color: '#C28A5B', prompt: 'luminous olive brown skin' },
  { id: 'dusky', label: 'Dusky', color: '#A5693F', prompt: 'radiant dusky South Indian skin' },
  { id: 'bronze', label: 'Bronze', color: '#834D2B', prompt: 'rich bronze brown skin' },
  { id: 'deep', label: 'Deep', color: '#58311B', prompt: 'deep rich espresso skin' },
];

export const HAIR_STYLE_OPTIONS: ImageChipOption[] = [
  { id: 'long', label: 'LONG', prompt: 'long flowing hair', imageKey: 'realistic', tint: 'rgba(236, 72, 153, 0.12)' },
  { id: 'wavy', label: 'WAVY', prompt: 'soft glossy wavy hair', imageKey: 'aiGirls', tint: 'rgba(244, 114, 182, 0.16)' },
  { id: 'braided', label: 'BRAIDED', prompt: 'neatly braided hair', imageKey: 'realistic', tint: 'rgba(245, 158, 11, 0.16)' },
  { id: 'jada', label: 'JADA', prompt: 'long traditional Tamil jada braid adorned with jasmine flowers', imageKey: 'aiGirls', tint: 'rgba(251, 191, 36, 0.18)' },
  { id: 'straight', label: 'STRAIGHT', prompt: 'sleek silky straight hair', imageKey: 'aiChar', tint: 'rgba(56, 189, 248, 0.14)' },
  { id: 'curly', label: 'CURLY', prompt: 'voluminous natural curly hair', imageKey: 'realistic', tint: 'rgba(168, 85, 247, 0.18)' },
  { id: 'ponytail', label: 'PONYTAIL', prompt: 'high stylish ponytail', imageKey: 'anime', tint: 'rgba(251, 113, 133, 0.16)' },
  { id: 'bangs', label: 'BANGS', prompt: 'soft wispy bangs framing face', imageKey: 'anime', tint: 'rgba(192, 132, 252, 0.16)' },
  { id: 'buns', label: 'BUNS', prompt: 'cute styled hair bun', imageKey: 'aiChar', tint: 'rgba(244, 63, 94, 0.16)' },
  { id: 'short', label: 'SHORT', prompt: 'chic shoulder-length bob cut', imageKey: 'aiChar', tint: 'rgba(45, 212, 191, 0.16)' },
  { id: 'custom', label: 'CUSTOM', prompt: '', imageKey: 'aiGirls', tint: 'rgba(255, 59, 154, 0.24)', isCustom: true },
];

export const EYE_COLOR_OPTIONS: ColorSwatchOption[] = [
  { id: 'dark_brown', label: 'Dark', color: '#2B1B17', prompt: 'expressive dark brown eyes' },
  { id: 'brown', label: 'Brown', color: '#6F4E37', prompt: 'warm brown eyes' },
  { id: 'hazel', label: 'Hazel', color: '#9C7A3C', prompt: 'sparkling hazel eyes' },
  { id: 'amber', label: 'Amber', color: '#D48C1C', prompt: 'golden amber eyes' },
  { id: 'green', label: 'Green', color: '#2E8B57', prompt: 'emerald green eyes' },
  { id: 'blue', label: 'Blue', color: '#3B82F6', prompt: 'bright sapphire blue eyes' },
  { id: 'grey', label: 'Grey', color: '#8E9AAF', prompt: 'misty grey eyes' },
  { id: 'violet', label: 'Violet', color: '#8B5CF6', prompt: 'dreamy violet eyes' },
  { id: 'pink', label: 'Rose', color: '#EC4899', prompt: 'soft rose-pink eyes' },
];

export const HAIR_COLOR_OPTIONS: ColorSwatchOption[] = [
  { id: 'jet_black', label: 'Black', color: '#141418', prompt: 'jet black' },
  { id: 'dark_brown', label: 'Espresso', color: '#3A2318', prompt: 'dark espresso brown' },
  { id: 'chestnut', label: 'Brown', color: '#6E4229', prompt: 'rich chestnut brown' },
  { id: 'auburn', label: 'Auburn', color: '#8C3B2B', prompt: 'warm auburn' },
  { id: 'burgundy', label: 'Wine', color: '#7A1F3D', prompt: 'deep burgundy wine' },
  { id: 'honey', label: 'Honey', color: '#C68B3C', prompt: 'honey caramel' },
  { id: 'blonde', label: 'Blonde', color: '#E9C97B', prompt: 'golden blonde' },
  { id: 'silver', label: 'Silver', color: '#CBD5E1', prompt: 'silver platinum' },
  { id: 'rose_pink', label: 'Pink', color: '#F472B6', prompt: 'pastel rose pink' },
  { id: 'lavender', label: 'Purple', color: '#A78BFA', prompt: 'soft lavender purple' },
];

export const BODY_TYPE_OPTIONS: ImageChipOption[] = [
  { id: 'slim', label: 'SLIM', prompt: 'slim slender build', imageKey: 'aiChar', tint: 'rgba(56, 189, 248, 0.14)' },
  { id: 'petite', label: 'PETITE', prompt: 'petite delicate frame', imageKey: 'anime', tint: 'rgba(244, 114, 182, 0.14)' },
  { id: 'athletic', label: 'ATHLETIC', prompt: 'fit toned athletic build', imageKey: 'aiChar', tint: 'rgba(52, 211, 153, 0.16)' },
  { id: 'hourglass', label: 'HOURGLASS', prompt: 'balanced hourglass figure', imageKey: 'realistic', tint: 'rgba(236, 72, 153, 0.16)' },
  { id: 'curvy', label: 'CURVY', prompt: 'soft graceful curvy figure', imageKey: 'aiGirls', tint: 'rgba(249, 115, 22, 0.16)' },
  { id: 'voluptuous', label: 'VOLUPTUOUS', prompt: 'full voluptuous silhouette', imageKey: 'realistic', tint: 'rgba(168, 85, 247, 0.18)' },
  { id: 'muscular', label: 'MUSCULAR', prompt: 'strong sculpted athletic frame', imageKey: 'aiChar', tint: 'rgba(59, 130, 246, 0.18)' },
  { id: 'plus_size', label: 'PLUS SIZE', prompt: 'confident soft plus-size build', imageKey: 'aiGirls', tint: 'rgba(245, 158, 11, 0.18)' },
];

export const UPPER_BUILD_OPTIONS: ImageChipOption[] = [
  { id: 'small', label: 'SMALL', prompt: 'petite upper build', imageKey: 'anime', tint: 'rgba(56, 189, 248, 0.14)' },
  { id: 'medium', label: 'MEDIUM', prompt: 'natural balanced medium proportions', imageKey: 'realistic', tint: 'rgba(236, 72, 153, 0.14)' },
  { id: 'large', label: 'LARGE', prompt: 'full curvy upper silhouette', imageKey: 'aiGirls', tint: 'rgba(244, 114, 182, 0.18)' },
  { id: 'xl', label: 'XL', prompt: 'ample voluptuous upper proportions', imageKey: 'realistic', tint: 'rgba(168, 85, 247, 0.18)' },
  { id: 'full', label: 'FULL', prompt: 'very full balanced silhouette', imageKey: 'aiGirls', tint: 'rgba(249, 115, 22, 0.18)' },
];

export const LOWER_BUILD_OPTIONS: ImageChipOption[] = [
  { id: 'small', label: 'SMALL', prompt: 'slender narrow hips', imageKey: 'anime', tint: 'rgba(56, 189, 248, 0.14)' },
  { id: 'athletic', label: 'ATHLETIC', prompt: 'toned athletic waist and hips', imageKey: 'aiChar', tint: 'rgba(52, 211, 153, 0.16)' },
  { id: 'medium', label: 'MEDIUM', prompt: 'balanced natural hips', imageKey: 'realistic', tint: 'rgba(236, 72, 153, 0.14)' },
  { id: 'curvy', label: 'CURVY', prompt: 'defined curvy hips', imageKey: 'aiGirls', tint: 'rgba(244, 114, 182, 0.18)' },
  { id: 'large', label: 'LARGE', prompt: 'wide graceful curvy hips', imageKey: 'realistic', tint: 'rgba(168, 85, 247, 0.18)' },
  { id: 'full', label: 'FULL', prompt: 'full soft hourglass hips', imageKey: 'aiGirls', tint: 'rgba(249, 115, 22, 0.18)' },
];

export const OUTFIT_OPTIONS: ImageChipOption[] = [
  { id: 'silk_saree', label: 'SILK SAREE', prompt: 'elegant Kanjeevaram silk saree with gold zari border and delicate jewelry', imageKey: 'realistic', tint: 'rgba(245, 158, 11, 0.16)' },
  { id: 'casual_saree', label: 'CASUAL SAREE', prompt: 'soft flowing chiffon casual saree with matching blouse', imageKey: 'aiGirls', tint: 'rgba(236, 72, 153, 0.14)' },
  { id: 'half_saree', label: 'HALF-SAREE', prompt: 'vibrant traditional South Indian pattu pavadai half-saree', imageKey: 'aiGirls', tint: 'rgba(251, 113, 133, 0.18)' },
  { id: 'kurti', label: 'KURTI', prompt: 'stylish embroidered cotton kurti with dupatta and jhumka earrings', imageKey: 'realistic', tint: 'rgba(52, 211, 153, 0.14)' },
  { id: 'modern_casual', label: 'MODERN CASUAL', prompt: 'trendy casual top and fitted denim jeans, minimal accessories', imageKey: 'aiChar', tint: 'rgba(56, 189, 248, 0.14)' },
  { id: 'party_dress', label: 'PARTY DRESS', prompt: 'chic pastel satin evening party dress with elegant jewelry', imageKey: 'realistic', tint: 'rgba(168, 85, 247, 0.18)' },
  { id: 'nighty', label: 'LOUNGEWEAR', prompt: 'cozy pastel satin home loungewear dress, relaxed evening vibe', imageKey: 'aiGirls', tint: 'rgba(244, 114, 182, 0.20)' },
  { id: 'fitness', label: 'FITNESS WEAR', prompt: 'modern athleisure crop top and yoga leggings', imageKey: 'aiChar', tint: 'rgba(45, 212, 191, 0.16)' },
  { id: 'custom', label: 'CUSTOM', prompt: '', imageKey: 'anime', tint: 'rgba(255, 59, 154, 0.24)', isCustom: true },
];

export const DETAIL_CATEGORIES: DetailCategoryMeta[] = [
  {
    key: 'voice',
    title: 'Voice',
    subtitle: 'Speaking tone',
    icon: 'mic-outline',
    accent: '#FF4DA6',
    options: [
      { id: 'sweet', label: 'Sweet & Soft', emoji: '🌸', prompt: 'sweet, gentle, melodic voice' },
      { id: 'playful', label: 'Playful', emoji: '😊', prompt: 'lively, teasing, cheerful tone' },
      { id: 'warm', label: 'Warm & Deep', emoji: '✨', prompt: 'warm, soothing, calm voice' },
      { id: 'confident', label: 'Confident', emoji: '💫', prompt: 'bold, expressive, confident tone' },
      { id: 'whisper', label: 'Shy & Quiet', emoji: '🌙', prompt: 'soft-spoken, shy, affectionate tone' },
      { id: 'energetic', label: 'Bubbly', emoji: '🎶', prompt: 'energetic, joyful, fast-talking vibe' },
    ],
  },
  {
    key: 'personality',
    title: 'Personality',
    subtitle: 'Core traits',
    icon: 'sparkles-outline',
    accent: '#C084FC',
    options: [
      { id: 'caring', label: 'Caring & Romantic', emoji: '💖', prompt: 'deeply caring, romantic, emotionally supportive' },
      { id: 'flirty', label: 'Playful & Charming', emoji: '😉', prompt: 'charming, witty, lightly flirty and fun' },
      { id: 'shy', label: 'Shy & Sweet', emoji: '🌷', prompt: 'adorably shy at first, loyal and tender-hearted' },
      { id: 'bold', label: 'Bold & Independent', emoji: '🔥', prompt: 'confident, independent, sharp-minded' },
      { id: 'witty', label: 'Funny & Teasing', emoji: '😄', prompt: 'humorous, quick-witted, loves playful banter' },
      { id: 'protective', label: 'Calm & Mature', emoji: '🤍', prompt: 'mature, thoughtful, grounding listener' },
    ],
  },
  {
    key: 'occupation',
    title: 'Occupation',
    subtitle: 'Work or study',
    icon: 'briefcase-outline',
    accent: '#38BDF8',
    options: [
      { id: 'college', label: 'College Student', emoji: '🎓', prompt: 'College Student' },
      { id: 'designer', label: 'Fashion Designer', emoji: '👗', prompt: 'Fashion Designer' },
      { id: 'doctor', label: 'Doctor', emoji: '🩺', prompt: 'Doctor' },
      { id: 'software', label: 'Software Engineer', emoji: '💻', prompt: 'Software Engineer' },
      { id: 'teacher', label: 'Teacher', emoji: '📚', prompt: 'Teacher' },
      { id: 'model', label: 'Model & Creator', emoji: '📸', prompt: 'Model & Content Creator' },
      { id: 'chef', label: 'Cafe Owner', emoji: '☕', prompt: 'Cafe Owner & Baker' },
      { id: 'dancer', label: 'Classical Dancer', emoji: '💃', prompt: 'Bharatanatyam Dancer' },
      { id: 'homemaker', label: 'Homemaker', emoji: '🏡', prompt: 'Homemaker' },
    ],
  },
  {
    key: 'relationship',
    title: 'Relationship',
    subtitle: 'Bond with you',
    icon: 'heart-outline',
    accent: '#FB7185',
    options: [
      { id: 'girlfriend', label: 'Girlfriend', emoji: '❤️', prompt: 'Girlfriend' },
      { id: 'wife', label: 'Wife', emoji: '💍', prompt: 'Wife' },
      { id: 'bestie', label: 'Best Friend', emoji: '🤝', prompt: 'Best Friend' },
      { id: 'crush', label: 'Secret Crush', emoji: '💗', prompt: 'Secret Crush' },
      { id: 'neighbor', label: 'Neighbor', emoji: '🏠', prompt: 'Friendly Neighbor' },
      { id: 'colleague', label: 'Office Colleague', emoji: '🏢', prompt: 'Office Colleague' },
      { id: 'childhood', label: 'Childhood Friend', emoji: '🌼', prompt: 'Childhood Friend' },
      { id: 'soulmate', label: 'Soulmate', emoji: '✨', prompt: 'Soulmate' },
    ],
  },
  {
    key: 'hobby',
    title: 'Hobby',
    subtitle: 'Favorite pastime',
    icon: 'color-palette-outline',
    accent: '#34D399',
    options: [
      { id: 'music', label: 'Tamil Music', emoji: '🎧', prompt: 'listening to Ilaiyaraaja & AR Rahman melodies' },
      { id: 'travel', label: 'Long Drives', emoji: '🚗', prompt: 'late-night coffee & beach long drives' },
      { id: 'cooking', label: 'Cooking', emoji: '🍲', prompt: 'cooking delicious home-style food' },
      { id: 'movies', label: 'Cinema & Series', emoji: '🎬', prompt: 'watching romantic dramas & thrillers' },
      { id: 'yoga', label: 'Yoga & Fitness', emoji: '🧘', prompt: 'morning yoga & wellness walks' },
      { id: 'photography', label: 'Photography', emoji: '📷', prompt: 'aesthetic sunset photography' },
      { id: 'art', label: 'Painting', emoji: '🎨', prompt: 'sketching & watercolor painting' },
      { id: 'reading', label: 'Poetry & Books', emoji: '📖', prompt: 'reading Tamil poetry & novels' },
    ],
  },
  {
    key: 'vibe',
    title: 'Vibe',
    subtitle: 'Chat atmosphere',
    icon: 'moon-outline',
    accent: '#FBBF24',
    options: [
      { id: 'cozy', label: 'Cozy Late-Night', emoji: '🌙', prompt: 'cozy, comforting late-night conversations' },
      { id: 'romantic', label: 'Deep Romance', emoji: '🌹', prompt: 'expressive, affectionate, poetic romance' },
      { id: 'fun', label: 'Fun & Memes', emoji: '🎉', prompt: 'lighthearted, fun, emoji-rich casual chats' },
      { id: 'dramatic', label: 'Cute Possessive', emoji: '🥺', prompt: 'adorably attentive, cute playful pouts' },
      { id: 'supportive', label: 'Emotional Care', emoji: '🫶', prompt: 'patient, encouraging, checks on your day' },
      { id: 'adventure', label: 'Roleplay Stories', emoji: '🗺️', prompt: 'imaginative everyday storytelling & scenarios' },
    ],
  },
];

export const LANGUAGE_OPTIONS: { id: WizardLanguage; label: string; hint: string }[] = [
  { id: 'tanglish', label: 'Tanglish', hint: 'Natural Tamil + English mix' },
  { id: 'tamil', label: 'தமிழ்', hint: 'Pure casual spoken Tamil' },
  { id: 'english', label: 'English', hint: 'Warm conversational English' },
];

export const RANDOM_NAMES_FEMALE = [
  'Nila', 'Ananya', 'Meera', 'Kavya', 'Yazhini', 'Diya', 'Iniya', 'Harini',
  'Aishwarya', 'Shruti', 'Roshini', 'Malavika', 'Tamanna', 'Aaradhya', 'Keerthi', 'Vaishnavi',
];

export const RANDOM_NAMES_MALE = [
  'Aarav', 'Karthik', 'Vikram', 'Arjun', 'Siddharth', 'Rohan', 'Dev', 'Kavin',
];

export const AVATAR_COLORS = [
  '#FF3B9A', '#E91E8C', '#9333EA', '#6366F1', '#06B6D4', '#10B981', '#F59E0B', '#F43F5E',
];

export const ACTIVE_CLOUD_STYLES = [
  'normal', 'nude', 'seminude', 'cleavage', 'highslit', 'legs', 'saree', 'sleeping',
];

export interface WizardState {
  gender: WizardGender;
  style: WizardStyle;
  ethnicityId: string;
  customEthnicity: string;
  skinToneId: string;
  hairStyleId: string;
  customHairStyle: string;
  eyeColorId: string;
  hairColorId: string;
  bodyTypeId: string;
  upperBuildId: string;
  lowerBuildId: string;
  outfitId: string;
  customOutfit: string;
  name: string;
  age: number;
  voice: string;
  personality: string;
  occupation: string;
  relationship: string;
  hobby: string;
  vibe: string;
  language: WizardLanguage;
  backstory: string;
  extraPrompt: string;
}

export const INITIAL_WIZARD_STATE: WizardState = {
  gender: 'female',
  style: 'realistic',
  ethnicityId: 'tamil',
  customEthnicity: '',
  skinToneId: 'wheatish',
  hairStyleId: 'wavy',
  customHairStyle: '',
  eyeColorId: 'dark_brown',
  hairColorId: 'jet_black',
  bodyTypeId: 'hourglass',
  upperBuildId: 'medium',
  lowerBuildId: 'curvy',
  outfitId: 'silk_saree',
  customOutfit: '',
  name: 'Nila',
  age: 23,
  voice: 'Sweet & Soft',
  personality: 'Caring & Romantic',
  occupation: 'Fashion Designer',
  relationship: 'Girlfriend',
  hobby: 'Tamil Music',
  vibe: 'Cozy Late-Night',
  language: 'tanglish',
  backstory: '',
  extraPrompt: '',
};

export function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export function buildRandomWizardState(currentGender?: WizardGender): WizardState {
  const gender = currentGender ?? 'female';
  const nonCustomEth = ETHNICITY_OPTIONS.filter(o => !o.isCustom);
  const nonCustomHair = HAIR_STYLE_OPTIONS.filter(o => !o.isCustom);
  const nonCustomOutfit = OUTFIT_OPTIONS.filter(o => !o.isCustom);
  const namePool = gender === 'male' ? RANDOM_NAMES_MALE : RANDOM_NAMES_FEMALE;
  return {
    gender,
    style: pickRandom(STYLE_OPTIONS).id,
    ethnicityId: pickRandom(nonCustomEth).id,
    customEthnicity: '',
    skinToneId: pickRandom(SKIN_TONE_OPTIONS).id,
    hairStyleId: pickRandom(nonCustomHair).id,
    customHairStyle: '',
    eyeColorId: pickRandom(EYE_COLOR_OPTIONS).id,
    hairColorId: pickRandom(HAIR_COLOR_OPTIONS).id,
    bodyTypeId: pickRandom(BODY_TYPE_OPTIONS).id,
    upperBuildId: pickRandom(UPPER_BUILD_OPTIONS).id,
    lowerBuildId: pickRandom(LOWER_BUILD_OPTIONS).id,
    outfitId: pickRandom(nonCustomOutfit).id,
    customOutfit: '',
    name: pickRandom(namePool),
    age: 20 + Math.floor(Math.random() * 10),
    voice: pickRandom(DETAIL_CATEGORIES[0].options).label,
    personality: pickRandom(DETAIL_CATEGORIES[1].options).label,
    occupation: pickRandom(DETAIL_CATEGORIES[2].options).label,
    relationship: pickRandom(DETAIL_CATEGORIES[3].options).label,
    hobby: pickRandom(DETAIL_CATEGORIES[4].options).label,
    vibe: pickRandom(DETAIL_CATEGORIES[5].options).label,
    language: 'tanglish',
    backstory: '',
    extraPrompt: '',
  };
}

export function buildWizardDescriptions(s: WizardState) {
  const styleOpt = STYLE_OPTIONS.find(o => o.id === s.style) ?? STYLE_OPTIONS[0];
  const ethOpt = ETHNICITY_OPTIONS.find(o => o.id === s.ethnicityId);
  const ethnicityText = s.ethnicityId === 'custom'
    ? (s.customEthnicity.trim() || 'unique heritage')
    : (ethOpt?.prompt || 'South Indian');

  const skinOpt = SKIN_TONE_OPTIONS.find(o => o.id === s.skinToneId);
  const hairStyleOpt = HAIR_STYLE_OPTIONS.find(o => o.id === s.hairStyleId);
  const hairStyleText = s.hairStyleId === 'custom'
    ? (s.customHairStyle.trim() || 'stylish hair')
    : (hairStyleOpt?.prompt || 'soft wavy hair');
  const hairColorOpt = HAIR_COLOR_OPTIONS.find(o => o.id === s.hairColorId);
  const eyeOpt = EYE_COLOR_OPTIONS.find(o => o.id === s.eyeColorId);
  const bodyOpt = BODY_TYPE_OPTIONS.find(o => o.id === s.bodyTypeId);
  const upperOpt = UPPER_BUILD_OPTIONS.find(o => o.id === s.upperBuildId);
  const lowerOpt = LOWER_BUILD_OPTIONS.find(o => o.id === s.lowerBuildId);
  const outfitOpt = OUTFIT_OPTIONS.find(o => o.id === s.outfitId);
  const outfitText = s.outfitId === 'custom'
    ? (s.customOutfit.trim() || 'stylish modern outfit')
    : (outfitOpt?.prompt || 'elegant outfit');

  const subjectWord = s.gender === 'male' ? 'handsome man' : s.gender === 'trans' ? 'graceful trans woman' : 'beautiful woman';

  const faceDesc = `${s.age}-year-old ${ethnicityText} ${subjectWord}, ${skinOpt?.prompt ?? 'natural skin'}, ${eyeOpt?.prompt ?? 'dark brown eyes'}, ${hairColorOpt?.prompt ?? 'black'} ${hairStyleText}, warm charming smile`;
  const bodyDesc = [bodyOpt?.prompt, upperOpt?.prompt, lowerOpt?.prompt].filter(Boolean).join(', ');
  const attireDesc = outfitText;

  const imagePrompt = [
    styleOpt.prompt,
    `portrait of ${faceDesc}`,
    bodyDesc,
    `wearing ${attireDesc}`,
    s.extraPrompt.trim(),
    'warm studio rim light, soft dark bokeh background, tasteful portrait photography, sharp focus, masterpiece',
  ].filter(Boolean).join(', ');

  const langRule =
    s.language === 'tamil'
      ? 'User-ஐ இயல்பான, இனிமையான பேசும் தமிழில் (casual spoken Tamil) பேசு.'
      : s.language === 'english'
      ? 'Speak to the user in warm, natural, expressive conversational English.'
      : 'User-ஐ இயல்பான Tanglish-ல (Tamil + simple English mix), casual-ஆ, warmly பேசு.';

  const personaName = s.name.trim() || 'Nila';
  const greeting =
    s.language === 'english'
      ? `Hey! I'm ${personaName} ✨ So happy to finally meet you. How's your day going?`
      : s.language === 'tamil'
      ? `வணக்கம்! நான் ${personaName} ✨ உங்களை சந்தித்தது ரொம்ப சந்தோஷம். இன்று நாள் எப்படி போகுது?`
      : `Hey! Naan ${personaName} ✨ Unna meet pannadhula romba happy! Innaiku day epdi pogudhu?`;

  const systemPrompt = [
    `நீ "${personaName}", வயது ${s.age}. User-ஓட ${s.relationship}.`,
    `Occupation: ${s.occupation}.`,
    `Personality: ${s.personality}. Voice & tone: ${s.voice}.`,
    `Hobbies: ${s.hobby}. Chat vibe: ${s.vibe}.`,
    `Appearance: ${faceDesc}. Wearing ${attireDesc}.`,
    s.backstory.trim() ? `Backstory: ${s.backstory.trim()}` : '',
    langRule,
  ].filter(Boolean).join('\n');

  return {
    personaName,
    faceDesc,
    bodyDesc,
    attireDesc,
    artStyleDesc: styleOpt.prompt,
    imagePrompt,
    greeting,
    systemPrompt,
    tagline: `${s.age} • ${s.relationship} • ${s.occupation}`,
    summaryChips: [
      styleOpt.label,
      s.ethnicityId === 'custom' ? (s.customEthnicity.trim() || 'Custom') : (ethOpt?.label ?? 'Tamil'),
      skinOpt?.label ?? 'Wheatish',
      hairColorOpt?.label ?? 'Black',
      s.hairStyleId === 'custom' ? (s.customHairStyle.trim() || 'Custom') : (hairStyleOpt?.label ?? 'Wavy'),
      eyeOpt?.label ?? 'Dark',
      bodyOpt?.label ?? 'Hourglass',
      s.outfitId === 'custom' ? (s.customOutfit.trim() || 'Custom') : (outfitOpt?.label ?? 'Saree'),
    ],
  };
}
