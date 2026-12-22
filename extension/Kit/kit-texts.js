// הטקסטים של תוסף דפדפן, מ-texts.js שנוצר מתיקיות lang. אותם כללים כמו Texts.cs:
// טקסט שחסר בתרגום מוצג בעברית, ולשפה שאין לה קובץ מוצגת אנגלית אם יש, ואם לא, עברית.
globalThis.KitTexts = {
  use(data, wanted = globalThis.navigator?.language || 'he') {
    const short = wanted.slice(0, 2).toLowerCase();
    const language = Object.hasOwn(data, short) ? short : data.en ? 'en' : 'he';
    return {
      language, locale: language, dir: ['he', 'yi', 'ar'].includes(language) ? 'rtl' : 'ltr',
      // מפתח שלא קיים בשום שפה מוחזר כמו שהוא, כדי שהתקלה תיראה
      t(key, values = {}) { return (data[language][key]?.trim() ? data[language][key] : data.he[key] ?? key).replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all); },
    };
  },
};
