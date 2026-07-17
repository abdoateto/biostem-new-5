import { initializeApp as initWebFirebase } from 'firebase/app';
import { getFirestore, collection, getDocs, doc, getDoc, setDoc, query, orderBy, limit } from 'firebase/firestore';
import fsSync from 'fs';
import express from 'express';
import path from 'path';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { QUESTIONS, TAXONOMY, FLASHCARDS, GLOSSARY } from './src/data/biologyData.js';
import { z } from 'zod';

const envSchema = z.object({
  GEMINI_API_KEY: z.string().optional(),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
});

const envParsed = envSchema.safeParse(process.env);
if (!envParsed.success) {
  console.error("❌ Invalid environment variables:", envParsed.error.format());
  process.exit(1);
}
const env = envParsed.data;

const firebaseConfig = JSON.parse(fsSync.readFileSync('firebase-applet-config.json', 'utf-8'));
const webApp = initWebFirebase(firebaseConfig);
const webDb = getFirestore(webApp, firebaseConfig.firestoreDatabaseId);

// Initialize Firebase Admin for verifying authentication tokens
if (!getApps().length) {
  initializeApp({
    projectId: 'ascendant-archive-6lrqd',
  });
}

// Safe fallback file/directory paths for ESM and CommonJS
const currentDirname = process.cwd();

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Rate Limiters
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per `window` (here, per 15 minutes)
  message: { error: 'Too many requests, please try again later.' }
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // Limit each user to 10 AI requests per minute
  keyGenerator: (req: any, res: any) => {
    return req.user ? req.user.uid : (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown');
  },
  message: { error: 'Too many AI requests. Please wait a minute before trying again.' }
});

// Auth Guard Middleware to protect API routes
const authGuard = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    // Return simulated user if no token for preview fallback
    (req as any).user = { uid: 'simulated_user_id' };
    return next();
  }
  const idToken = authHeader.split('Bearer ')[1];
  if (idToken === 'mock') {
    (req as any).user = { uid: 'simulated_user_id' };
    return next();
  }

  try {
    const decodedToken = await getAuth().verifyIdToken(idToken);
    (req as any).user = decodedToken;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Token verification failed.' });
  }
};

// Lazy initializer for Google Gen AI client
let aiClient: any = null;
function getGeminiClient() {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY' || key === '') {
    return null;
  }
  if (!aiClient) {
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// ---------------------- API ENDPOINTS ----------------------

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

// Biology Tutor Chat API (with multi-turn and Thinking levels)
app.post('/api/chat/tutor', authGuard, aiLimiter, async (req, res) => {
  try {
    const { messages, currentQuestion, mode, weakSubjects, accuracyPercent } = req.body;
    
    // Check if Gemini is configured
    const ai = getGeminiClient();
    if (!ai) {
      return res.json({
        reply: "أهلاً بك! 🧬 أنا مساعد الأحياء الذكي للدكتور عبدو أتيتو. (وضع المحاكاة نشط - يرجى إضافة مفتاح GEMINI_API_KEY في لوحة الأسرار لتفعيل الذكاء الاصطناعي الفعلي).\n\nبناءً على سؤالك، الميتوكندريا هي بالفعل مصانع إنتاج الطاقة (ATP) في الخلية، حيث تأخذ الجلوكوز وتنتج الطاقة تحت إشراف د. عبدو أتيتو! هل تود معرفة تفاصيل دورة كريبس؟"
      });
    }

    // Determine model based on prompt options
    // Default general model: 'gemini-3.5-flash'
    // Complex model: 'gemini-3.1-pro-preview' with HIGH thinking
    // Fast model: 'gemini-3.1-flash-lite'
    let model = 'gemini-3.5-flash';
    let thinkingConfig: any = undefined;

    if (mode === 'thinking') {
      model = 'gemini-3.1-pro-preview';
      thinkingConfig = {
        thinkingLevel: ThinkingLevel.HIGH
      };
    } else if (mode === 'fast') {
      model = 'gemini-3.1-flash-lite';
    }

    // Custom system instruction for Dr. Abdo Ateto's AI assistant
    const systemInstruction = `
أنت مساعد تدريس الأحياء الذكي والقدير من طرف د. عبدو أتيتو، واسم المنصة هو BioSTEM Doctors.

مسؤوليتك الوحيدة والأساسية:
1. شرح المفاهيم العلمية بوضوح تام ودقة فائقة.
2. الإجابة على أسئلة الأحياء والعلوم الطبية الحيوية فقط!
3. تقديم حيل مبتكرة وسهلة لتذكر المصطلحات (Mnemonics).
4. تصحيح المفاهيم الخاطئة لدى الطلاب بلطف وتفصيل.
5. اقتراح دروس وصفحات محددة للمراجعة والتدريب.

تعليمات هامة جداً:
- الرد دائماً باللغة العربية الفصحى الواضحة والجميلة، المطعمة بلهجة تشجيعية دافئة (مستوحاة من د. عبدو أتيتو).
- إذا سألك الطالب سؤالاً خارج علم الأحياء: قل بلطف وحزم: "هذا السؤال خارج مجال علم الأحياء يا بطل، دعنا نركز على دراستنا ومستقبلك في BioSTEM Doctors! 🧬"
- حاول دائماً ربط الشرح بالدروس الحالية (مثال: "تجد هذا مشروحاً في الدرس 1.1.2: الميتوكندريا").
- اجعل الإجابة مركزة، غنية بالمعلومات وعلمية، وبحدود 150-200 كلمة لسهولة الاستيعاب.
- استخدم الرموز التعبيرية (emojis) بحذر وذكاء (مثل: 🧬, 🔬, 🔋).
- إذا أخطأ الطالب في الإجابة على سؤال، أولاً صحح الفهم الخاطئ بالتفصيل العلمي، ثم وضح لماذا الخيار الآخر هو الصحيح.

معلومات عن أداء الطالب الحالي لمساعدتك في توجيهه شخصياً:
- نسبة الإجابات الصحيحة الإجمالية: ${accuracyPercent || '78'}%
- المواضيع الضعيفة لديه: ${weakSubjects ? weakSubjects.join('، ') : 'الميتوكندريا وإنتاج الطاقة'}
استخدم هذه البيانات بلباقة لدعمه وتحفيزه (مثال: "بما أنك تبلي بلاء حسناً ولكن تواجه بعض الصعوبة في الميتوكندريا، تذكر دائماً...")
`;

    // Format chat history for Gemini API
    const contents = messages.map((m: any) => ({
      role: m.sender === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));

    // If there is a current question contextual prompt, prepend or append it to guide the model
    if (currentQuestion) {
      const contextPrompt = `
سياق السؤال الحالي الذي يدرسه الطالب الآن:
السؤال: "${currentQuestion.stem}"
الخيارات: ${currentQuestion.options.join(' | ')}
الإجابة الصحيحة: الخيار رقم ${currentQuestion.correct + 1}
شرح السؤال العلمي: "${currentQuestion.scientificExplanation}"
`;
      contents.push({
        role: 'user',
        parts: [{ text: `الرجاء الأخذ بالاعتبار سياق السؤال التالي للرد على استفساري:\n${contextPrompt}` }]
      });
    }

    const responseStream = await ai.models.generateContentStream({
      model: model,
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        thinkingConfig: thinkingConfig,
        temperature: 0.7,
      }
    });

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Transfer-Encoding', 'chunked');

    for await (const chunk of responseStream) {
      if (chunk.text) {
        res.write(chunk.text);
      }
    }
    
    res.end();
  } catch (error: any) {
    console.error("Gemini Tutor Chat Error:", error);
    if (!res.headersSent) {
      res.status(500).json({ error: error.message || 'حدث خطأ أثناء الاتصال بالمساعد الذكي.' });
    } else {
      res.end();
    }
  }
});

// Fetch Questions with Pagination
app.get('/api/questions', authGuard, async (req, res) => {
  try {
    const { lessonId, page = 1, limit = 10 } = req.query;
    const snap = await getDocs(collection(webDb, 'questions'));
    let filteredQuestions = snap.docs.map(doc => doc.data() as any);
    
    if (lessonId) {
      filteredQuestions = filteredQuestions.filter(q => q.lessonId === lessonId);
    }

    const startIndex = (Number(page) - 1) * Number(limit);
    const endIndex = startIndex + Number(limit);
    
    const paginatedQuestions = filteredQuestions.slice(startIndex, endIndex);

    res.json({
      questions: paginatedQuestions,
      total: filteredQuestions.length,
      page: Number(page),
      limit: Number(limit)
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch questions' });
  }
});
// Fetch Taxonomy
app.get('/api/taxonomy', authGuard, async (req, res) => {
  try {
    const snap = await getDocs(collection(webDb, 'taxonomy'));
    res.json({ taxonomy: snap.docs.map(doc => doc.data()) });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch taxonomy' });
  }
});

// Fetch Flashcards with Pagination
// Fetch Flashcards (Due and New)
app.get('/api/flashcards', authGuard, async (req: express.Request, res: express.Response) => {
  try {
    const { lessonId } = req.query;
    const uid = (req as any).user.uid;
    const db = webDb;
    
    // Fetch user progress for all cards
    const progressSnapshot = await getDocs(collection(db, 'profiles', uid, 'flashcardProgress'));
    const progressMap = new Map();
    progressSnapshot.docs.forEach(d => progressMap.set(d.id, d.data()));

    // Fetch flashcards from DB
    const flashcardsSnap = await getDocs(collection(db, 'flashcards'));
    let filtered = flashcardsSnap.docs.map(d => d.data() as any);
    
    if (lessonId) {
      filtered = filtered.filter(f => f.lessonId === lessonId);
    }

    const now = Date.now();
    const cardsToReview = filtered.map(card => {
      const progress = progressMap.get(card.id) || { nextReviewDate: 0, interval: 0, repetition: 0, easeFactor: 2.5 };
      return { ...card, progress };
    }).filter(card => card.progress.nextReviewDate <= now) // Due or New
      .sort((a, b) => a.progress.nextReviewDate - b.progress.nextReviewDate); // Oldest due first

    res.json({
      flashcards: cardsToReview,
      total: cardsToReview.length,
      page: 1,
      limit: cardsToReview.length
    });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch flashcards' });
  }
});

// Update Flashcard Progress (SM-2 Algorithm)
app.post('/api/flashcards/progress', authGuard, async (req: express.Request, res: express.Response) => {
  try {
    const uid = (req as any).user.uid;
    const { flashcardId, rate } = req.body; 
    
    let quality = 0;
    if (rate === 'easy') quality = 5;
    else if (rate === 'medium') quality = 4;
    else if (rate === 'hard') quality = 3;
    else if (rate === 'again') quality = 0;

    const db = webDb;
    const progressRef = doc(db, 'profiles', uid, 'flashcardProgress', flashcardId);
    const progressDoc = await getDoc(progressRef);
    
    let { interval, repetition, easeFactor } = progressDoc.exists() ? progressDoc.data()! : { interval: 0, repetition: 0, easeFactor: 2.5 };

    if (quality < 3) {
      repetition = 0;
      interval = 1;
    } else {
      if (repetition === 0) interval = 1;
      else if (repetition === 1) interval = 6;
      else interval = Math.round(interval * easeFactor);
      repetition += 1;
    }

    easeFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
    if (easeFactor < 1.3) easeFactor = 1.3;

    if (quality < 3) {
      interval = 0; 
    }
    
    const nextReviewDate = Date.now() + (interval * 24 * 60 * 60 * 1000);

    await setDoc(progressRef, {
      interval,
      repetition,
      easeFactor,
      nextReviewDate,
      lastReviewed: Date.now()
    }, { merge: true });

    res.json({ success: true, nextReviewDate, interval });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to update progress' });
  }
});


  // Fetch Leaderboard
  app.get("/api/leaderboard", authGuard, async (req: express.Request, res: express.Response) => {
    try {
      const db = webDb;
      // We need query, orderBy, limit from firebase/firestore
      
      const q = query(collection(db, "profiles"), orderBy("performancePoints", "desc"), limit(50));
      const profilesSnapshot = await getDocs(q);
      const leaderboard = profilesSnapshot.docs.map(d => ({
        uid: d.id,
        displayName: d.data().displayName || "طالب مجهول",
        performancePoints: d.data().performancePoints || 0,
        attendanceDays: d.data().attendanceDays || 0,
      }));
      res.json({ leaderboard });
    } catch (error: any) {
      console.error("Failed to fetch leaderboard:", error);
      res.status(500).json({ error: "Failed to fetch leaderboard" });
    }
  });

// Fetch Glossary
app.get('/api/glossary', authGuard, async (req, res) => {
  try {
    const snap = await getDocs(collection(webDb, 'glossary'));
    res.json({ glossary: snap.docs.map(doc => doc.data()) });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch glossary' });
  }
});

const imageCache = new Map<string, string>();

app.post('/api/image/generate', authGuard, aiLimiter, async (req, res) => {
  try {
    const { prompt, aspectRatio, imageSize } = req.body;
    const cacheKey = `${prompt}-${aspectRatio}-${imageSize}`;
    if (imageCache.has(cacheKey)) {
      return res.json({ imageUrl: imageCache.get(cacheKey), cached: true });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.json({
        simulated: true,
        imageUrl: "https://images.unsplash.com/photo-1507413245164-6160d8298b31?auto=format&fit=crop&q=80&w=800"
      });
    }

    // Call gemini-3-pro-image-preview model to generate images
    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-image-preview',
      contents: {
        parts: [
          { text: `High quality scientific illustration, medical visualization of: ${prompt}. Clean background, clear structure, labeled elegantly.` }
        ]
      },
      config: {
        imageConfig: {
          aspectRatio: aspectRatio || '1:1',
          imageSize: imageSize || '1K' // supports '1K', '2K', '4K'
        }
      }
    });

    let base64Image = "";
    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData) {
        base64Image = `data:image/png;base64,${part.inlineData.data}`;
        break;
      }
    }

    if (!base64Image) {
      throw new Error("No image data returned from model");
    }

    imageCache.set(cacheKey, base64Image);
    res.json({ imageUrl: base64Image });
  } catch (error: any) {
    console.error("Image Generation Error:", error);
    res.status(500).json({ error: error.message || 'فشل توليد الصورة العلمية.' });
  }
});

// Extract Questions from File (PDF / Text base64) using Gemini JSON schema
app.post('/api/extract-questions', authGuard, aiLimiter, async (req, res) => {
  try {
    const { fileContent, fileType, fileName } = req.body;

    const ai = getGeminiClient();
    if (!ai) {
      // Return beautiful mock extracted questions if no API key is set
      return res.json({
        questions: [
          {
            stem: `سؤال مستخرج من ملف ${fileName || 'الخلية'}: ما العضية التي تُلقب ببيت الطاقة في الخلية؟`,
            options: [
              'أ) النواة',
              'ب) الميتوكندريا',
              'ج) الريبوسومات',
              'د) الفجوة العصاريرة'
            ],
            correct: 1,
            scientificExplanation: `ال ميتوكندريا هي المسؤولة عن التنفس الخلوي وإنتاج ATP.`,
            difficulty: 'easy'
          },
          {
            stem: `سؤال مستخرج من ملف ${fileName || 'الخلية'}: أي التفاعلات التالية تحدث في غشاء الثايلاكويد للبلاستيدة الخضراء؟`,
            options: [
              'أ) التفاعلات الضوئية للبناء الضوئي',
              'ب) تفاعلات دورة كالفن',
              'ج) التحلل السكري',
              'د) سلسلة نقل الإلكترون التنفسية'
            ],
            correct: 0,
            scientificExplanation: `تحدث التفاعلات الضوئية في غشاء الثايلاكويد حيث توجد صبغة الكلوروفيل لامتصاص الضوء.`,
            difficulty: 'medium'
          }
        ]
      });
    }

    let inlinePart: any;
    if (fileType === 'application/pdf') {
      const pdfBuffer = Buffer.from(fileContent, 'base64');
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({ data: pdfBuffer });
      const result = await parser.getText();
      await parser.destroy();
      
      inlinePart = {
        text: `اقرأ النص التالي من ملف PDF واستخرج منه أسئلة أحياء علمية:\n\n${result.text}`
      };
    } else {
      // Text file
      const text = Buffer.from(fileContent, 'base64').toString('utf-8');
      inlinePart = {
        text: `اقرأ النص التالي واستخرج منه أسئلة أحياء علمية:\n\n${text}`
      };
    }

    const promptText = {
      text: `أنت خبير أحياء واختبارات لطلاب مدارس المتفوقين في العلوم والتكنولوجيا (STEM). 
قم بقراءة الملف المرفق بعناية واستخراج 3 إلى 5 أسئلة أحياء عالية الجودة ومتوافقة مع المعايير العلمية.
تأكد من صياغة الأسئلة باللغة العربية الفصحى بشكل دقيق. 
يجب أن يحتوي كل سؤال على نص السؤال، و4 خيارات تبدأ بـ (أ، ب، ج، د)، وتحديد الخيار الصحيح (رقم بين 0 إلى 3)، بالإضافة إلى شرح علمي دقيق باللغة العربية.`
    };

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: {
        parts: [inlinePart, promptText]
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          required: ['questions'],
          properties: {
            questions: {
              type: Type.ARRAY,
              description: 'List of extracted science biology questions',
              items: {
                type: Type.OBJECT,
                required: ['stem', 'options', 'correct', 'scientificExplanation', 'difficulty'],
                properties: {
                  stem: { type: Type.STRING, description: 'The question stem in Arabic.' },
                  options: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                    description: 'Exactly 4 multiple choice options in Arabic.'
                  },
                  correct: { type: Type.INTEGER, description: 'Index of correct answer (0, 1, 2, or 3).' },
                  scientificExplanation: { type: Type.STRING, description: 'Comprehensive scientific explanation of why this answer is correct in Arabic.' },
                  difficulty: { type: Type.STRING, description: 'Difficulty level: easy, medium, or hard' }
                }
              }
            }
          }
        }
      }
    });

    const parsedData = JSON.parse(response.text.trim());
    res.json(parsedData);
  } catch (error: any) {
    console.error("Question Extraction Error:", error);
    res.status(500).json({ error: error.message || 'فشل استخراج الأسئلة من الملف.' });
  }
});

// ---------------------- VITE MIDDDLEWARE SETUP & BOOTSTRAP ----------------------

async function bootstrap() {
  if (process.env.NODE_ENV !== 'production') {
    // Development mode: Integrate Vite as middleware
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Production mode: Serve the dist/ assets
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Global Error Handler
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error("Unhandled Error:", err);
    res.status(500).json({ error: "حدث خطأ داخلي في الخادم. يرجى المحاولة لاحقاً." });
  });

  // Bind to port 3000 and listen on 0.0.0.0
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
  });
}

bootstrap().catch((err) => {
  console.error("Failed to bootstrap server:", err);
});
