/* global Tesseract */
(() => {
  const API_KEY_STORAGE = "textdoc-ocr-api-key";
  const HF_ENDPOINT = "https://api-inference.huggingface.co/models";
  const HF_ROUTER_ENDPOINT = "https://router.huggingface.co/hf-inference/models";
  const OCR_SPACE_ENDPOINT = "https://api.ocr.space/parse/image";
  const OCR_SPACE_DEMO_KEY = "helloworld";

  const HF_MODELS = {
    printed: "microsoft/trocr-base-printed",
    handwriting: "microsoft/trocr-base-handwritten",
  };

  function sleep(ms) {
    return new Promise((resolve) => {
      window.setTimeout(resolve, ms);
    });
  }

  function loadApiKey() {
    return localStorage.getItem(API_KEY_STORAGE) || "";
  }

  function saveApiKey(value) {
    if (value) {
      localStorage.setItem(API_KEY_STORAGE, value.trim());
    } else {
      localStorage.removeItem(API_KEY_STORAGE);
    }
  }

  function loadImageElement(file) {
    const url = URL.createObjectURL(file);
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Could not load image"));
      };
      image.src = url;
    });
  }

  async function canvasToJpegBlob(image, maxDimension, quality) {
    const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
    const scale = Math.min(1, maxDimension / longestSide);
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode image"))),
        "image/jpeg",
        quality,
      );
    });
  }

  async function prepareImageBlob(file, maxBytes = 950_000) {
    const image = await loadImageElement(file);
    let maxDimension = 3200;
    let quality = 0.92;

    for (let attempt = 0; attempt < 10; attempt += 1) {
      const blob = await canvasToJpegBlob(image, maxDimension, quality);
      if (blob.size <= maxBytes) return blob;
      quality -= 0.08;
      if (quality < 0.55) {
        maxDimension = Math.round(maxDimension * 0.82);
        quality = 0.88;
      }
    }

    return canvasToJpegBlob(image, 1500, 0.72);
  }

  function parseHfOcrResponse(payload) {
    if (Array.isArray(payload)) {
      const text = payload
        .map((item) => item?.generated_text ?? item?.text ?? "")
        .filter(Boolean)
        .join("\n")
        .trim();
      if (text) return text;
    }
    if (typeof payload?.generated_text === "string") return payload.generated_text.trim();
    if (typeof payload?.text === "string") return payload.text.trim();
    if (typeof payload?.[0]?.generated_text === "string") return payload[0].generated_text.trim();
    return "";
  }

  async function callHuggingFace(model, blob, token) {
    const endpoints = [`${HF_ENDPOINT}/${model}`, `${HF_ROUTER_ENDPOINT}/${model}`];
    let lastError = new Error("Hugging Face OCR failed");

    for (const endpoint of endpoints) {
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            "Content-Type": blob.type || "image/jpeg",
          },
          body: blob,
        });

        if (response.status === 503) {
          const payload = await response.json().catch(() => ({}));
          const waitSeconds = Math.min(20, Number(payload.estimated_time) || 8);
          await sleep(waitSeconds * 1000);
          continue;
        }

        if (!response.ok) {
          const detail = await response.text();
          lastError = new Error(detail || `Hugging Face error (${response.status})`);
          break;
        }

        const payload = await response.json();
        const text = parseHfOcrResponse(payload);
        if (text) return text;
        lastError = new Error("Model returned empty text");
        break;
      }
    }

    throw lastError;
  }

  function hfModelsForTextType(textType) {
    if (textType === "handwriting") return [HF_MODELS.handwriting];
    if (textType === "printed") return [HF_MODELS.printed];
    return [HF_MODELS.printed, HF_MODELS.handwriting];
  }

  async function recognizeHuggingFace(file, { textType, apiKey, onProgress, onStatus }) {
    const blob = await prepareImageBlob(file);
    const token = apiKey || loadApiKey();
    const models = hfModelsForTextType(textType);
    let best = "";

    for (let index = 0; index < models.length; index += 1) {
      const model = models[index];
      onStatus?.(`Running ML model (${model.split("/").pop()})...`);
      onProgress?.((index + 0.2) / models.length);
      const text = await callHuggingFace(model, blob, token);
      if (text.length > best.length) best = text;
      onProgress?.((index + 1) / models.length);
      if (textType !== "auto" || text.length > 24) break;
    }

    return best;
  }

  function mapOcrSpaceLanguage(language, textType) {
    if (textType === "handwriting" || language === "eng+por") return "auto";
    const map = {
      eng: "eng",
      por: "por",
      spa: "spa",
      fra: "fre",
    };
    return map[language] ?? "eng";
  }

  async function recognizeOcrSpace(file, { language, textType, apiKey, onProgress, onStatus }) {
    onStatus?.("Calling OCR.space API...");
    onProgress?.(0.15);

    const blob = await prepareImageBlob(file, 950_000);
    const formData = new FormData();
    const key = apiKey || loadApiKey() || OCR_SPACE_DEMO_KEY;

    formData.append("apikey", key);
    formData.append("language", mapOcrSpaceLanguage(language, textType));
    formData.append("OCREngine", "2");
    formData.append("scale", "true");
    formData.append("detectOrientation", "true");
    formData.append("isTable", "false");
    formData.append("file", blob, "scan.jpg");

    const response = await fetch(OCR_SPACE_ENDPOINT, {
      method: "POST",
      body: formData,
    });

    onProgress?.(0.85);

    if (!response.ok) {
      throw new Error(`OCR.space error (${response.status})`);
    }

    const payload = await response.json();
    if (payload.IsErroredOnProcessing) {
      const message = payload.ErrorMessage?.[0] || payload.ErrorDetails || "OCR.space could not read the image";
      throw new Error(message);
    }

    const text = (payload.ParsedResults ?? [])
      .map((result) => result.ParsedText?.trim())
      .filter(Boolean)
      .join("\n\n")
      .trim();

    onProgress?.(1);
    return text;
  }

  function psm(name, fallback) {
    return window.Tesseract?.PSM?.[name] ?? fallback;
  }

  function buildScaledCanvas(image, minDimension) {
    const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
    const scale = Math.max(1, minDimension / longestSide);
    const width = Math.round(image.naturalWidth * scale);
    const height = Math.round(image.naturalHeight * scale);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return { canvas, context, width, height };
  }

  function readGrayValues(context, width, height) {
    const { data } = context.getImageData(0, 0, width, height);
    const grayValues = new Uint8Array(width * height);
    for (let index = 0, grayIndex = 0; index < data.length; index += 4, grayIndex += 1) {
      grayValues[grayIndex] = Math.round(
        data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114,
      );
    }
    return { data, grayValues };
  }

  function writeGrayToCanvasFixed(context, width, height, data, grayValues) {
    for (let index = 0, grayIndex = 0; index < data.length; index += 4, grayIndex += 1) {
      const value = grayValues[grayIndex];
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
    context.putImageData(new ImageData(data, width, height), 0, 0);
  }

  function stretchContrast(grayValues, shadowPercent, highlightPercent, inkBoost = 1) {
    const sorted = Uint8Array.from(grayValues).sort();
    const shadow = sorted[Math.floor(sorted.length * shadowPercent)] ?? 0;
    const highlight = sorted[Math.floor(sorted.length * highlightPercent)] ?? 255;
    const spread = Math.max(20, highlight - shadow);
    const output = new Uint8Array(grayValues.length);
    for (let index = 0; index < grayValues.length; index += 1) {
      const normalized = ((grayValues[index] - shadow) / spread) * 255;
      const boosted = normalized < 150
        ? normalized * (0.9 * inkBoost)
        : 150 + (normalized - 150) * (1.05 * inkBoost);
      output[index] = Math.max(0, Math.min(255, Math.round(boosted)));
    }
    return output;
  }

  function sharpenGray(grayValues, width, height) {
    const output = Uint8Array.from(grayValues);
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const index = y * width + x;
        const blur = (
          grayValues[index - 1] + grayValues[index + 1]
          + grayValues[index - width] + grayValues[index + width]
        ) / 4;
        output[index] = Math.max(0, Math.min(255, Math.round(grayValues[index] + (grayValues[index] - blur) * 1.35)));
      }
    }
    return output;
  }

  function otsuThreshold(grayValues) {
    const histogram = new Array(256).fill(0);
    for (const value of grayValues) histogram[value] += 1;
    const total = grayValues.length;
    let sum = 0;
    for (let tone = 0; tone < 256; tone += 1) sum += tone * histogram[tone];
    let sumBackground = 0;
    let weightBackground = 0;
    let bestVariance = 0;
    let threshold = 128;
    for (let tone = 0; tone < 256; tone += 1) {
      weightBackground += histogram[tone];
      if (!weightBackground) continue;
      const weightForeground = total - weightBackground;
      if (!weightForeground) break;
      sumBackground += tone * histogram[tone];
      const meanBackground = sumBackground / weightBackground;
      const meanForeground = (sum - sumBackground) / weightForeground;
      const between = weightBackground * weightForeground * (meanBackground - meanForeground) ** 2;
      if (between > bestVariance) {
        bestVariance = between;
        threshold = tone;
      }
    }
    return threshold;
  }

  function applyOtsu(grayValues) {
    const threshold = otsuThreshold(grayValues);
    const output = new Uint8Array(grayValues.length);
    for (let index = 0; index < grayValues.length; index += 1) {
      output[index] = grayValues[index] < threshold ? 0 : 255;
    }
    return output;
  }

  function createPreparedCanvas(image, profile) {
    const { canvas, context, width, height } = buildScaledCanvas(image, profile.minDimension);
    const { data, grayValues } = readGrayValues(context, width, height);
    let processed = grayValues;
    if (profile.preprocess === "printed") {
      processed = stretchContrast(grayValues, 0.03, 0.97, 1.08);
    } else if (profile.preprocess === "handwriting-soft") {
      processed = sharpenGray(stretchContrast(grayValues, 0.06, 0.94, 0.95), width, height);
    } else if (profile.preprocess === "handwriting-otsu") {
      processed = applyOtsu(sharpenGray(stretchContrast(grayValues, 0.08, 0.92, 0.9), width, height));
    }
    writeGrayToCanvasFixed(context, width, height, data, processed);
    return canvas;
  }

  function wordsToText(data, minWordConfidence) {
    const words = (data.words ?? [])
      .filter((word) => (word.confidence ?? 0) >= minWordConfidence && word.text?.trim())
      .map((word) => ({
        text: word.text.trim(),
        line: word.line_num ?? word.block_num ?? 0,
        left: word.bbox?.x0 ?? 0,
      }));
    if (!words.length) return "";
    const lines = new Map();
    for (const word of words) {
      if (!lines.has(word.line)) lines.set(word.line, []);
      lines.get(word.line).push(word);
    }
    return [...lines.keys()]
      .sort((a, b) => a - b)
      .map((lineNumber) => lines.get(lineNumber).sort((a, b) => a.left - b.left).map((w) => w.text).join(" "))
      .join("\n")
      .trim();
  }

  function textFromOcrData(data, plan) {
    if (plan.preferWords) {
      const wordText = wordsToText(data, plan.wordConfidence);
      if (wordText) return wordText;
    }
    const lines = (data.lines ?? [])
      .map((line) => ({ text: line.text?.trim() ?? "", confidence: line.confidence ?? 0 }))
      .filter((line) => line.text);
    const confidentLines = lines.filter((line) => line.confidence >= plan.lineConfidence);
    const chosen = confidentLines.length ? confidentLines : lines;
    const joined = chosen.map((line) => line.text).join("\n").trim();
    if (joined) return joined;
    return (data.text ?? "").replace(/[^\S\n]+/g, " ").trim();
  }

  function scoreOcrResult(text, confidence) {
    const letters = (text.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
    const digits = (text.match(/\d/g) ?? []).length;
    return confidence + Math.min(24, (letters + digits * 0.35) * 0.35) + Math.min(12, text.length * 0.04);
  }

  function buildScanPlans(textType) {
    const printed = {
      label: "printed",
      minDimension: 2200,
      preprocess: "printed",
      lineConfidence: 48,
      wordConfidence: 38,
      preferWords: false,
      pageModes: [psm("AUTO_OSD", "1"), psm("AUTO", "3"), psm("SINGLE_BLOCK", "6")],
    };
    const handwritingSoft = {
      label: "handwriting-soft",
      minDimension: 2800,
      preprocess: "handwriting-soft",
      lineConfidence: 24,
      wordConfidence: 18,
      preferWords: true,
      pageModes: [psm("SPARSE_TEXT", "11"), psm("AUTO_OSD", "1"), psm("RAW_LINE", "13")],
    };
    const handwritingOtsu = {
      label: "handwriting-otsu",
      minDimension: 2800,
      preprocess: "handwriting-otsu",
      lineConfidence: 22,
      wordConfidence: 16,
      preferWords: true,
      pageModes: [psm("SPARSE_TEXT", "11"), psm("SINGLE_BLOCK", "6")],
    };
    if (textType === "printed") return [printed];
    if (textType === "handwriting") return [handwritingSoft, handwritingOtsu];
    return [printed, handwritingSoft, handwritingOtsu];
  }

  async function recognizeTesseract(file, { language, textType, onProgress }) {
    if (!window.Tesseract) throw new Error("Tesseract is not loaded");

    const image = await loadImageElement(file);
    const plans = buildScanPlans(textType).map((plan) => ({
      ...plan,
      canvas: createPreparedCanvas(image, plan),
    }));

    let best = { text: "", score: -1, confidence: 0 };
    let completedSteps = 0;
    const totalSteps = plans.reduce((sum, plan) => sum + plan.pageModes.length, 0);
    const reportProgress = (stepProgress = 0) => {
      onProgress?.(Math.min(0.99, (completedSteps + stepProgress) / totalSteps));
    };

    const worker = await window.Tesseract.createWorker(language, 1, {
      logger(event) {
        if (event.status === "recognizing text") reportProgress(event.progress ?? 0);
      },
    });

    const consider = (text, confidence) => {
      const score = scoreOcrResult(text, confidence);
      if (text && score > best.score) best = { text, score, confidence };
    };

    try {
      await worker.setParameters({ preserve_interword_spaces: "1", user_defined_dpi: "300" });
      for (const plan of plans) {
        for (const pageMode of plan.pageModes) {
          await worker.setParameters({ tessedit_pageseg_mode: pageMode });
          const { data } = await worker.recognize(plan.canvas);
          consider(textFromOcrData(data, plan), data.confidence ?? 0);
          completedSteps += 1;
          reportProgress(0);
          if (textType === "auto" && plan.label === "printed" && best.confidence >= 78 && best.text.length > 28) {
            return best.text;
          }
        }
        if (textType !== "auto" || best.confidence >= 72) break;
      }
    } finally {
      await worker.terminate();
    }

    return best.text;
  }

  function buildProviderChain(engine, textType, language, hasApiKey) {
    if (engine === "local") return ["tesseract"];
    if (engine === "huggingface") return ["huggingface", "ocrspace", "tesseract"];
    if (engine === "ocrspace") return ["ocrspace", "huggingface", "tesseract"];

    if (textType === "handwriting") return ["huggingface", "ocrspace", "tesseract"];
    if (language === "por" || language === "eng+por") {
      return hasApiKey ? ["ocrspace", "huggingface", "tesseract"] : ["huggingface", "ocrspace", "tesseract"];
    }
    return hasApiKey ? ["ocrspace", "huggingface", "tesseract"] : ["huggingface", "ocrspace", "tesseract"];
  }

  function providerLabel(provider) {
    return {
      huggingface: "ML model",
      ocrspace: "OCR.space",
      tesseract: "local Tesseract",
    }[provider] ?? provider;
  }

  async function recognize(file, options) {
    const {
      engine = "smart",
      language = "eng+por",
      textType = "auto",
      apiKey = "",
      onProgress,
      onStatus,
    } = options;

    const hasApiKey = Boolean(apiKey || loadApiKey());
    const chain = buildProviderChain(engine, textType, language, hasApiKey);
    const errors = [];

    for (let index = 0; index < chain.length; index += 1) {
      const provider = chain[index];
      const baseProgress = index / chain.length;

      try {
        onStatus?.(`Trying ${providerLabel(provider)}...`);

        if (provider === "huggingface") {
          const text = await recognizeHuggingFace(file, {
            textType,
            apiKey,
            onProgress: (value) => onProgress?.(baseProgress + (value / chain.length) * 0.9),
            onStatus,
          });
          if (text) return { text, provider };
          errors.push(`${providerLabel(provider)}: no text detected`);
          continue;
        }

        if (provider === "ocrspace") {
          const text = await recognizeOcrSpace(file, {
            language,
            textType,
            apiKey,
            onProgress: (value) => onProgress?.(baseProgress + (value / chain.length) * 0.9),
            onStatus,
          });
          if (text) return { text, provider };
          errors.push(`${providerLabel(provider)}: no text detected`);
          continue;
        }

        if (provider === "tesseract") {
          const text = await recognizeTesseract(file, {
            language,
            textType,
            onProgress: (value) => onProgress?.(baseProgress + (value / chain.length) * 0.9),
          });
          if (text) return { text, provider };
          errors.push(`${providerLabel(provider)}: no text detected`);
        }
      } catch (error) {
        errors.push(`${providerLabel(provider)}: ${error.message || "failed"}`);
      }
    }

    throw new Error(errors.join(" · ") || "OCR failed");
  }

  window.OcrService = {
    recognize,
    loadApiKey,
    saveApiKey,
    API_KEY_STORAGE,
  };
})();
