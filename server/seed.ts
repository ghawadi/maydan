import type { Quiz } from '../shared/types';

export function seedQuizzes(ownerId: string, now: number): Quiz[] {
  const mk = (
    title: string,
    subject: string,
    language: 'en' | 'ar',
    rows: [string, string, string, string, string][],
    tag: string,
  ): Quiz => ({
    id: `seed_${tag}`,
    ownerId,
    title,
    subject,
    language,
    createdAt: now,
    updatedAt: now,
    questions: rows.map((r, i) => ({
      id: `seed_${tag}_${i + 1}`,
      prompt: r[0],
      answer: r[1],
      wrong: [r[2], r[3], r[4]],
    })),
  });

  return [
    mk('World Geography', 'Geography', 'en', [
      ['What is the capital of Japan?', 'Tokyo', 'Osaka', 'Kyoto', 'Seoul'],
      ['Which is the longest river in Africa?', 'The Nile', 'The Congo', 'The Niger', 'The Zambezi'],
      ['Which continent is the Sahara Desert on?', 'Africa', 'Asia', 'Australia', 'South America'],
      ['What is the largest ocean on Earth?', 'The Pacific Ocean', 'The Atlantic Ocean', 'The Indian Ocean', 'The Arctic Ocean'],
      ['Which country is home to the city of Barcelona?', 'Spain', 'Portugal', 'Italy', 'France'],
      ['Mount Everest sits on the border of Nepal and which country?', 'China', 'India', 'Bhutan', 'Pakistan'],
      ['What is the capital of Australia?', 'Canberra', 'Sydney', 'Melbourne', 'Perth'],
      ['Which sea separates Europe from Africa?', 'The Mediterranean Sea', 'The Red Sea', 'The Black Sea', 'The Caspian Sea'],
      ['Which is the largest country in the world by area?', 'Russia', 'Canada', 'China', 'The United States'],
      ['The Amazon rainforest is mostly located in which country?', 'Brazil', 'Peru', 'Colombia', 'Venezuela'],
      ['Which desert is the driest place on Earth?', 'The Atacama Desert', 'The Mojave Desert', 'The Gobi Desert', 'The Kalahari Desert'],
      ['What is the capital of Saudi Arabia?', 'Riyadh', 'Jeddah', 'Mecca', 'Dammam'],
      ['Which strait separates Spain from Morocco?', 'The Strait of Gibraltar', 'The Bosphorus', 'The Strait of Hormuz', 'The Strait of Malacca'],
      ['Which US state is the largest by area?', 'Alaska', 'Texas', 'California', 'Montana'],
    ], 'geo'),
    mk('Science Sprint', 'Science', 'en', [
      ['What is the chemical symbol for water?', 'H2O', 'CO2', 'O2', 'NaCl'],
      ['Which planet is known as the Red Planet?', 'Mars', 'Venus', 'Jupiter', 'Mercury'],
      ['What gas do plants absorb from the air for photosynthesis?', 'Carbon dioxide', 'Oxygen', 'Nitrogen', 'Hydrogen'],
      ['How many bones are in the adult human body?', '206', '186', '226', '300'],
      ['What force keeps the planets in orbit around the Sun?', 'Gravity', 'Friction', 'Magnetism', 'Electricity'],
      ['What is the powerhouse of the cell?', 'The mitochondria', 'The nucleus', 'The ribosome', 'The cell wall'],
      ['At what temperature does water boil at sea level in Celsius?', '100 °C', '90 °C', '80 °C', '120 °C'],
      ['Which blood cells help fight infection?', 'White blood cells', 'Red blood cells', 'Platelets', 'Plasma cells'],
      ['What is the speed of light in a vacuum, approximately?', '300,000 km/s', '150,000 km/s', '30,000 km/s', '3,000,000 km/s'],
      ['Which element has the atomic number 1?', 'Hydrogen', 'Helium', 'Oxygen', 'Carbon'],
      ['What type of rock is formed from cooled lava?', 'Igneous rock', 'Sedimentary rock', 'Metamorphic rock', 'Limestone'],
      ['Which organ pumps blood around the body?', 'The heart', 'The lungs', 'The liver', 'The kidneys'],
    ], 'sci'),
    mk('معلومات عامة', 'معلومات عامة', 'ar', [
      ['ما هي عاصمة المملكة العربية السعودية؟', 'الرياض', 'جدة', 'الدمام', 'مكة المكرمة'],
      ['كم عدد أيام السنة الميلادية؟', '365 يوماً', '360 يوماً', '354 يوماً', '370 يوماً'],
      ['ما هو أكبر كوكب في المجموعة الشمسية؟', 'المشتري', 'زحل', 'الأرض', 'نبتون'],
      ['ما هي أطول سورة في القرآن الكريم؟', 'سورة البقرة', 'سورة آل عمران', 'سورة النساء', 'سورة المائدة'],
      ['ما هو الحيوان المعروف بملك الغابة؟', 'الأسد', 'النمر', 'الفيل', 'الذئب'],
      ['في أي قارة تقع مصر؟', 'أفريقيا', 'آسيا', 'أوروبا', 'أستراليا'],
      ['ما هو الغاز الذي نتنفسه للبقاء أحياء؟', 'الأكسجين', 'النيتروجين', 'ثاني أكسيد الكربون', 'الهيليوم'],
      ['كم عدد ألوان قوس قزح؟', 'سبعة ألوان', 'خمسة ألوان', 'ستة ألوان', 'ثمانية ألوان'],
      ['ما هي أكبر قارة في العالم من حيث المساحة؟', 'آسيا', 'أفريقيا', 'أوروبا', 'أمريكا الشمالية'],
      ['ما هو أطول نهر في العالم؟', 'نهر النيل', 'نهر الأمازون', 'نهر المسيسيبي', 'نهر اليانغتسي'],
      ['ما هو المعدن الأكثر استخداماً في صناعة الأسلاك الكهربائية؟', 'النحاس', 'الحديد', 'الذهب', 'الرصاص'],
      ['كم عدد أضلاع الشكل السداسي؟', 'ستة أضلاع', 'خمسة أضلاع', 'سبعة أضلاع', 'ثمانية أضلاع'],
      ['ما هي أصغر دولة في العالم من حيث المساحة؟', 'الفاتيكان', 'موناكو', 'مالطا', 'البحرين'],
      ['ما هو الكوكب الأقرب إلى الشمس؟', 'عطارد', 'الزهرة', 'الأرض', 'المريخ'],
    ], 'ar'),
  ];
}
