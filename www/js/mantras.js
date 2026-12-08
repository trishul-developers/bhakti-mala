/**
 * Bhakti Mala — Sacred Mantras, Bead Materials & Curated Themes
 * 100% offline-first, zero external dependencies.
 */

export const BUILT_IN_MANTRAS = [
  {
    id: 'ram',
    deity: 'Rama',
    recommendedBead: 'tulsi',
    defaultTarget: 108,
    scripts: {
      devanagari: 'श्री राम जय राम जय जय राम',
      iast: 'Śrī Rāma Jaya Rāma Jaya Jaya Rāma',
      kannada: 'ಶ್ರೀ ರಾಮ ಜಯ ರಾಮ ಜಯ ಜಯ ರಾಮ',
      tamil: 'ஸ்ரீ ராம ஜெய ராம ஜெய ஜெய ராம',
      telugu: 'శ్రీ రామ జయ రామ జయ జయ రామ',
    },
    meaning: {
      en: 'Victory to Lord Rama — the embodiment of dharma, serenity, and inner radiance.',
      hi: 'भगवान श्री राम की जय — धर्म, शांति और अंतरात्मा के प्रकाश का स्मरण।',
    },
  },
  {
    id: 'radha',
    deity: 'Radha',
    recommendedBead: 'tulsi',
    defaultTarget: 108,
    scripts: {
      devanagari: 'राधे राधे',
      iast: 'Rādhe Rādhe',
      kannada: 'ರಾಧೇ ರಾಧೇ',
      tamil: 'ராதே ராதே',
      telugu: 'రాధే రాధే',
    },
    meaning: {
      en: 'Calling upon Shrimati Radharani — pure devotion, grace, and selfless divine love.',
      hi: 'श्रीमती राधारानी का स्मरण — निश्छल भक्ति, करुणा और दिव्य प्रेम।',
    },
  },
  {
    id: 'radha_krishna',
    deity: 'Radha Krishna',
    recommendedBead: 'tulsi',
    defaultTarget: 108,
    scripts: {
      devanagari: 'श्री राधा कृष्णाय नमः',
      iast: 'Śrī Rādhā Kṛṣṇāya Namaḥ',
      kannada: 'ಶ್ರೀ ರಾಧಾ ಕೃಷ್ಣಾಯ ನಮಃ',
      tamil: 'ஸ்ரீ ராதா கிருஷ்ணாய நமஃ',
      telugu: 'శ్రీ రాధా కృష్ణాయ నమః',
    },
    meaning: {
      en: 'Salutations to the eternal union of Shri Radha and Shri Krishna.',
      hi: 'श्री राधा और श्री कृष्ण के नित्य युगल स्वरूप को सादर नमन।',
    },
  },
  {
    id: 'shiva',
    deity: 'Shiva',
    recommendedBead: 'rudraksha',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ नमः शिवाय',
      iast: 'Oṁ Namaḥ Śivāya',
      kannada: 'ಓಂ ನಮಃ ಶಿವಾಯ',
      tamil: 'ஓம் நமசிவாய',
      telugu: 'ఓం నమః శివాయ',
    },
    meaning: {
      en: 'The sacred Panchakshara — bowing to Shiva, the auspicious stillness within all.',
      hi: 'पंचाक्षर महामंत्र — कल्याणकारी, शांत और अनंत भगवान शिव को नमन।',
    },
  },
  {
    id: 'ganesha',
    deity: 'Ganesha',
    recommendedBead: 'rudraksha',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ गं गणपतये नमः',
      iast: 'Oṁ Gaṁ Gaṇapataye Namaḥ',
      kannada: 'ಓಂ ಗಂ ಗಣಪತಯೇ ನಮಃ',
      tamil: 'ஓம் கம் கணபதயே நமஃ',
      telugu: 'ఓం గం గణపతయే నమః',
    },
    meaning: {
      en: 'Salutations to Lord Ganapati — remover of obstacles and bestower of wisdom.',
      hi: 'विघ्नहर्ता और बुद्धि के दाता भगवान श्री गणेश को नमन।',
    },
  },
  {
    id: 'durga',
    deity: 'Devi',
    recommendedBead: 'kamal_gatta',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ दुं दुर्गायै नमः',
      iast: 'Oṁ Duṁ Durgāyai Namaḥ',
      kannada: 'ಓಂ ದುಂ ದುರ್ಗಾಯೈ ನಮಃ',
      tamil: 'ஓம் தும் துர்காயை நமஃ',
      telugu: 'ఓం దుం దుర్గాయై నమః',
    },
    meaning: {
      en: 'Salutations to Maa Durga — protective strength, courage, and maternal grace.',
      hi: 'माँ दुर्गा को नमन — अभय, शक्ति, साहस और मातृ कृपा का आह्वान।',
    },
  },
  {
    id: 'hanuman',
    deity: 'Hanuman',
    recommendedBead: 'rudraksha',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ हं हनुमते नमः',
      iast: 'Oṁ Haṁ Hanumate Namaḥ',
      kannada: 'ಓಂ ಹಂ ಹನುಮತೇ ನಮಃ',
      tamil: 'ஓம் ஹம் ஹனுமதே நமஃ',
      telugu: 'ఓం హం హనుమతే నమః',
    },
    meaning: {
      en: 'Salutations to Lord Hanuman — fearless devotion, vitality, and steadfast service.',
      hi: 'अतुलित बल, निर्भीकता और अनन्य भक्ति के प्रतीक श्री हनुमान को नमन।',
    },
  },
  {
    id: 'gayatri',
    deity: 'Surya / Gayatri',
    recommendedBead: 'sphatik',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ भूर्भुवः स्वः तत्सवितुर्वरेण्यं भर्गो देवस्य धीमहि धियो यो नः प्रचोदयात्',
      iast: 'Oṁ Bhūr Bhuvaḥ Svaḥ Tat Savitur Vareṇyaṁ Bhargo Devasya Dhīmahi Dhiyo Yo Naḥ Pracodayāt',
      kannada: 'ಓಂ ಭೂರ್ಭುವಃ ಸ್ವಃ ತತ್ಸವಿತುರ್ವರೇಣ್ಯಂ ಭರ್ಗೋ ದೇವಸ್ಯ ಧೀಮಹಿ ಧಿಯೋ ಯೋ ನಃ ಪ್ರಚೋದಯಾತ್',
      tamil: 'ஓம் பூர்புவஃ ஸ்வஃ தத்ஸவிதுர்வரேண்யம் பர்கோ தேவஸ்ய தீமஹி தியோ யோ நஃ ப்ரசோதயாத்',
      telugu: 'ఓం భూర్భువః స్వః తత్సవితుర్వరేణ్యం భర్గో దేవస్య ధీమహి ధియో యో నః ప్రచోదయాత్',
    },
    meaning: {
      en: 'We meditate upon the radiant splendor of the Divine Sun; may It illuminate our intellect.',
      hi: 'हम उस परम तेजस्वी सविता देव का ध्यान करते हैं; वे हमारी बुद्धि को सन्मार्ग की ओर प्रेरित करें।',
    },
  },
  {
    id: 'krishna',
    deity: 'Krishna',
    recommendedBead: 'tulsi',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ नमो भगवते वासुदेवाय',
      iast: 'Oṁ Namo Bhagavate Vāsudevāya',
      kannada: 'ಓಂ ನಮೋ ಭಗವತೇ ವಾಸುದೇವಾಯ',
      tamil: 'ஓம் நமோ பகவதே வாசுதேவாய',
      telugu: 'ఓం నమో భగవతే వాసుదేవాయ',
    },
    meaning: {
      en: 'The Dwadashakshara mantra — surrendering to Lord Vasudeva, who dwells in all beings.',
      hi: 'द्वादशाक्षर महामंत्र — सर्वव्यापी भगवान श्री वासुदेव को पूर्ण समर्पण।',
    },
  },
  {
    id: 'vishnu',
    deity: 'Vishnu',
    recommendedBead: 'tulsi',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ श्री विष्णवे नमः',
      iast: 'Oṁ Śrī Viṣṇave Namaḥ',
      kannada: 'ಓಂ ಶ್ರೀ ವಿಷ್ಣವೇ ನಮಃ',
      tamil: 'ஓம் ஸ்ரீ விஷ்ணவே நமஃ',
      telugu: 'ఓం శ్రీ విష్ణవే నమః',
    },
    meaning: {
      en: 'Salutations to Lord Vishnu — the all-pervading preserver of cosmic harmony.',
      hi: 'सृष्टि के पालनहार, सर्वव्यापी भगवान श्री विष्णु को नमन।',
    },
  },
  {
    id: 'mahamrityunjaya',
    deity: 'Shiva',
    recommendedBead: 'rudraksha',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ त्र्यम्बकं यजामहे सुगन्धिं पुष्टिवर्धनम् उर्वारुकमिव बन्धनान् मृत्योर्मुक्षीय माऽमृतात्',
      iast: 'Oṁ Tryambakaṁ Yajāmahe Sugandhiṁ Puṣṭi-Vardhanam Urvārukam Iva Bandhanān Mṛtyor Mukṣīya Mā’mṛtāt',
      kannada: 'ಓಂ ತ್ರಯಂಬಕಂ ಯಜಾಮಹೇ ಸುಗಂಧಿಂ ಪುಷ್ಟಿವರ್ಧನಮ್ ಉರ್ವಾರುಕಮಿವ ಬಂಧನಾನ್ ಮೃತ್ಯೋರ್ಮುಕ್ಷೀಯ ಮಾಽಮೃತಾತ್',
      tamil: 'ஓம் த்ர்யம்பகம் யஜாமஹே சுகந்திம் புஷ்டிவர்தனம் உர்வாருகமிவ பந்தனான் ம்ருத்யோர்முக்ஷீய மாம்ருதாத்',
      telugu: 'ఓం త్రయంబకం యజామహే సుగంధిం పుష్టివర్ధనమ్ ఉర్వారుకమివ బంధనాన్ మృత్యోర్ముక్షీయ మామృతాత్',
    },
    meaning: {
      en: 'We worship the Three-Eyed Lord who nourishes all; may He liberate us into immortality.',
      hi: 'हम त्रिनेत्र, सुगंधित और पोषणकर्ता भगवान शिव की उपासना करते हैं; वे हमें बंधनों से मुक्त कर अमरत्व प्रदान करें।',
    },
  },
  {
    id: 'narayana',
    deity: 'Vishnu',
    recommendedBead: 'chandan',
    defaultTarget: 108,
    scripts: {
      devanagari: 'ॐ नमो नारायणाय',
      iast: 'Oṁ Namo Nārāyaṇāya',
      kannada: 'ಓಂ ನಮೋ ನಾರಾಯಣಾಯ',
      tamil: 'ஓம் நமோ நாராயணாய',
      telugu: 'ఓం నమో నారాయణాయ',
    },
    meaning: {
      en: 'The Ashtakshara mantra — bowing to Lord Narayana, the eternal refuge of peace.',
      hi: 'अष्टाक्षर मंत्र — शांति और शरण के अनंत स्रोत भगवान श्री नारायण को नमन।',
    },
  },
];

export const BEAD_MATERIALS = {
  rudraksha: {
    id: 'rudraksha',
    name: 'Rudraksha',
    sanskrit: 'रुद्राक्ष',
    description: 'Textured Himalayan five-mukhi beads for Shiva & Shakti sadhana.',
    baseColor: '#7A4326',
    highlightColor: '#B87247',
    shadowColor: '#3B1D0E',
    knotColor: '#C85A17',
    grooveColor: '#4A2411',
    sheen: 0.25,
    roughness: 0.85,
  },
  tulsi: {
    id: 'tulsi',
    name: 'Tulsi',
    sanskrit: 'तुलसी',
    description: 'Sacred Vrindavan basil wood beads for Rama & Krishna bhakti.',
    baseColor: '#C7A26B',
    highlightColor: '#E8CFA2',
    shadowColor: '#7D5C31',
    knotColor: '#D9A441',
    grooveColor: '#9C7846',
    sheen: 0.35,
    roughness: 0.55,
  },
  chandan: {
    id: 'chandan',
    name: 'Chandan',
    sanskrit: 'चन्दन',
    description: 'Smooth Mysore sandalwood beads for calming, contemplative japa.',
    baseColor: '#B57B45',
    highlightColor: '#DFB07C',
    shadowColor: '#69401E',
    knotColor: '#A64B2A',
    grooveColor: '#8B592C',
    sheen: 0.45,
    roughness: 0.35,
  },
  sphatik: {
    id: 'sphatik',
    name: 'Sphatik',
    sanskrit: 'स्फटिक',
    description: 'Cooling clear quartz crystal beads for Gayatri & clarity.',
    baseColor: '#DCE8F2',
    highlightColor: '#FFFFFF',
    shadowColor: '#8EA8BE',
    knotColor: '#D9A441',
    grooveColor: '#B4C9DC',
    sheen: 0.92,
    roughness: 0.08,
    translucent: true,
  },
  kamal_gatta: {
    id: 'kamal_gatta',
    name: 'Kamal Gatta',
    sanskrit: 'कमल गट्टा',
    description: 'Deep matte lotus seed beads revered in Devi & Lakshmi upasana.',
    baseColor: '#3D2B24',
    highlightColor: '#735447',
    shadowColor: '#1A110E',
    knotColor: '#C85A17',
    grooveColor: '#261914',
    sheen: 0.3,
    roughness: 0.6,
  },
};

export const THEMES = {
  dhyana: {
    id: 'dhyana',
    name: 'Dhyana AMOLED',
    subtitle: 'True black & Diya Gold',
    isDark: true,
    bg: '#000000',
    surface: '#12100E',
    accent: '#E39B3E',
    ink: '#F4ECE1',
    swatchColors: ['#000000', '#12100E', '#E39B3E'],
  },
  saffron: {
    id: 'saffron',
    name: 'Saffron Dawn',
    subtitle: 'Warm parchment & Kumkum',
    isDark: false,
    bg: '#FAF3E8',
    surface: '#F2E5D0',
    accent: '#C85A17',
    ink: '#2B1B12',
    swatchColors: ['#FAF3E8', '#F2E5D0', '#C85A17'],
  },
  sandalwood: {
    id: 'sandalwood',
    name: 'Sandalwood Ashram',
    subtitle: 'Ivory linen & Chandan',
    isDark: false,
    bg: '#F7F2E7',
    surface: '#EBE1CE',
    accent: '#8C5A2B',
    ink: '#2E2318',
    swatchColors: ['#F7F2E7', '#EBE1CE', '#8C5A2B'],
  },
  kashi: {
    id: 'kashi',
    name: 'Kashi Velvet',
    subtitle: 'Deep maroon & Kashi Gold',
    isDark: true,
    bg: '#1E0B0E',
    surface: '#2D1116',
    accent: '#D9A441',
    ink: '#FAF0DC',
    swatchColors: ['#1E0B0E', '#2D1116', '#D9A441'],
  },
};

/**
 * Returns all built-in mantras followed by any user-created custom mantras.
 * @param {Array} [customMantras=[]]
 * @returns {Array}
 */
export function getAllMantras(customMantras = []) {
  const safeCustom = Array.isArray(customMantras) ? customMantras : [];
  return [...BUILT_IN_MANTRAS, ...safeCustom];
}

/**
 * Finds a mantra by its id across built-in and custom mantras.
 * Falls back to the first built-in mantra if not found.
 * @param {string} id
 * @param {Array} [customMantras=[]]
 * @returns {Object}
 */
export function getMantraById(id, customMantras = []) {
  const all = getAllMantras(customMantras);
  return all.find((m) => m.id === id) || BUILT_IN_MANTRAS[0];
}
