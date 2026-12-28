// הגדרות האתר. משנים כאן בלבד.
export const CONFIG = {
  // הכתובת של הסקריפט ב-Google (מסתיימת ב-/exec). כל עוד היא ריקה, האתר עובד במצב הדגמה.
  API: 'https://script.google.com/macros/s/AKfycbw-VN5XFQdWlWisyMVtNGfDI526vC1vHiiH_03-Yubrn5uH59ENd2MD3MbTavOvjVBr/exec',
  // קישור למתנה (המערכת של רן). כל עוד הוא ריק, הכפתור מראה "בקרוב".
  PAY_URL: 'https://gift4event.com/noam-and-moriel-WYFU',
  // ה-Wi-Fi של האולם, למטה בדף האורחים (ריק = לא מוצג)
  WIFI: { name: 'Yarok', pass: '1020304050' },
  COUPLE: 'נועם ומוריאל',
  DATE: '27.12.2026',
  VENUE: 'ירוק על המים',
  // סרטונים ב"תמונות לזוג": בערב עד דקה ו-200MB (כדי שה-Wi-Fi יישאר מהיר למגנטים). מ-FREE_FROM בלי הגבלת אורך, עד 300MB.
  // אחרי החתונה: כרטיס פתיחה של תודה, והמגנטים ובקשות השירים יורדים מהדף (שאקו ו-DJ שוהם כבר בבית)
  AFTER: '2026-12-28T02:00:00+02:00',
  VIDEO: { sec: 60, mb: 200, mbAfter: 300, freeFrom: '2026-12-28T02:00:00+02:00' },
};
