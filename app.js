const sourceText = document.querySelector("#sourceText");
const previewPage = document.querySelector("#previewPage");
const documentTitle = document.querySelector("#documentTitle");
const authorName = document.querySelector("#authorName");
const fontFamily = document.querySelector("#fontFamily");
const fontSize = document.querySelector("#fontSize");
const paperSize = document.querySelector("#paperSize");
const lineHeight = document.querySelector("#lineHeight");
const firstLineTitle = document.querySelector("#firstLineTitle");
const preserveBreaks = document.querySelector("#preserveBreaks");
const wordCount = document.querySelector("#wordCount");
const pageCount = document.querySelector("#pageCount");
const statusText = document.querySelector("#statusText");
const fileInput = document.querySelector("#fileInput");
const imageInput = document.querySelector("#imageInput");
const fileName = document.querySelector("#fileName");
const ocrPanel = document.querySelector("#ocrPanel");
const imagePreview = document.querySelector("#imagePreview");
const ocrTitle = document.querySelector("#ocrTitle");
const ocrMessage = document.querySelector("#ocrMessage");
const ocrProgress = document.querySelector("#ocrProgress");
const ocrLanguage = document.querySelector("#ocrLanguage");
const ocrTextType = document.querySelector("#ocrTextType");
const ocrEngine = document.querySelector("#ocrEngine");
const ocrApiKey = document.querySelector("#ocrApiKey");

const sampleText = `Project Notes

This app turns raw written text into a clean document preview.

Paste notes, journal entries, meeting minutes, class work, or drafted letters. Then choose the title, font, spacing, and export format.

The Word-compatible document opens in Microsoft Word, Google Docs, LibreOffice, and most office apps.`;

const controls = [
  sourceText,
  documentTitle,
  authorName,
  fontFamily,
  fontSize,
  paperSize,
  lineHeight,
  firstLineTitle,
  preserveBreaks,
];

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function slugify(value) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "converted-document";
}

function getDocumentParts() {
  const raw = sourceText.value.trim();
  const lines = raw.split(/\r?\n/).map((line) => line.trimEnd());
  const useFirstLine = firstLineTitle.checked && lines[0]?.trim();
  const title = useFirstLine ? lines[0].trim() : documentTitle.value.trim() || "Converted Document";
  const bodyLines = useFirstLine ? lines.slice(1) : lines;
  const normalized = bodyLines.join("\n").trim();
  const paragraphs = preserveBreaks.checked
    ? normalized.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean)
    : normalized.split(/\n+/).map((block) => block.trim()).filter(Boolean);

  return { raw, title, paragraphs };
}

function paragraphToHtml(paragraph) {
  if (preserveBreaks.checked) {
    return escapeHtml(paragraph).replace(/\n/g, "<br>");
  }

  return escapeHtml(paragraph.replace(/\s+/g, " "));
}

function buildDocumentHtml({ standalone = false } = {}) {
  const { title, paragraphs } = getDocumentParts();
  const author = authorName.value.trim();
  const page = paperSize.value === "a4" ? "A4" : "Letter";
  const body = paragraphs.length
    ? paragraphs.map((paragraph) => `<p>${paragraphToHtml(paragraph)}</p>`).join("\n")
    : '<p class="empty">Start typing to build your document.</p>';
  const authorLine = author ? `<p class="byline">By ${escapeHtml(author)}</p>` : "";
  const article = `<h2>${escapeHtml(title)}</h2>${authorLine}${body}`;

  if (!standalone) {
    return article;
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <style>
    @page { size: ${page}; margin: 0.75in; }
    body {
      color: #1f2623;
      font-family: ${fontFamily.value};
      font-size: ${fontSize.value}pt;
      line-height: ${lineHeight.value};
    }
    h1, h2 { line-height: 1.15; margin: 0 0 18px; }
    p { margin: 0 0 1em; }
    .byline { color: #58625e; margin-top: -8px; }
    .empty { color: #8b8f8c; }
  </style>
</head>
<body>
  ${article}
</body>
</html>`;
}

function updatePreview() {
  const { raw } = getDocumentParts();
  const words = raw ? raw.match(/\b[\w'-]+\b/g) || [] : [];
  const estimatedPages = Math.max(1, Math.ceil(words.length / 500));

  previewPage.innerHTML = buildDocumentHtml();
  previewPage.style.fontFamily = fontFamily.value;
  previewPage.style.fontSize = `${fontSize.value}pt`;
  previewPage.style.lineHeight = lineHeight.value;
  wordCount.textContent = words.length.toString();
  pageCount.textContent = estimatedPages.toString();
  statusText.textContent = raw ? "Updated" : "Ready";
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function plainText() {
  const { title, paragraphs } = getDocumentParts();
  const author = authorName.value.trim();
  return [
    title,
    author ? `By ${author}` : "",
    ...paragraphs,
  ].filter(Boolean).join("\n\n");
}

function markdownText() {
  const { title, paragraphs } = getDocumentParts();
  const author = authorName.value.trim();
  return [
    `# ${title}`,
    author ? `_${author}_` : "",
    ...paragraphs,
  ].filter(Boolean).join("\n\n");
}

function exportBaseName() {
  return slugify(getDocumentParts().title);
}

function setOcrStatus(title, message, progress) {
  ocrPanel.hidden = false;
  ocrTitle.textContent = title;
  ocrMessage.textContent = message;
  if (progress !== undefined) {
    ocrProgress.value = progress;
  }
  statusText.textContent = title;
}

function appendDetectedText(detectedText) {
  sourceText.value = sourceText.value.trim()
    ? `${sourceText.value.trim()}\n\n${detectedText}`
    : detectedText;
  updatePreview();
  statusText.textContent = "Image text added";
}

if (ocrApiKey && window.OcrService) {
  ocrApiKey.value = window.OcrService.loadApiKey();
  ocrApiKey.addEventListener("change", () => {
    window.OcrService.saveApiKey(ocrApiKey.value);
  });
}

controls.forEach((control) => {
  control.addEventListener("input", updatePreview);
  control.addEventListener("change", updatePreview);
});

document.querySelector("#sampleBtn").addEventListener("click", () => {
  sourceText.value = sampleText;
  documentTitle.value = "Project Notes";
  updatePreview();
});

document.querySelector("#clearBtn").addEventListener("click", () => {
  sourceText.value = "";
  fileInput.value = "";
  imageInput.value = "";
  fileName.textContent = "No file selected";
  ocrPanel.hidden = true;
  imagePreview.removeAttribute("src");
  updatePreview();
  sourceText.focus();
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files?.[0];
  if (!file) return;

  sourceText.value = await file.text();
  fileName.textContent = file.name;
  if (!documentTitle.value || documentTitle.value === "Converted Document") {
    documentTitle.value = file.name.replace(/\.[^.]+$/, "");
  }
  updatePreview();
});

imageInput.addEventListener("change", async () => {
  const file = imageInput.files?.[0];
  if (!file) return;

  fileName.textContent = file.name;
  imagePreview.src = URL.createObjectURL(file);
  setOcrStatus("Scanning image", "Reading text from the uploaded image...", 8);

  try {
    if (window.OcrService) {
      const language = ocrLanguage?.value || "eng+por";
      const textType = ocrTextType?.value || "auto";
      const engine = ocrEngine?.value || "smart";
      setOcrStatus("Scanning image", "Preparing image for cloud OCR...", 8);

      const { text: detectedText, provider } = await window.OcrService.recognize(file, {
        engine,
        language,
        textType,
        apiKey: ocrApiKey?.value?.trim() || "",
        onProgress: (progress) => {
          const percent = Math.min(99, Math.round(8 + progress * 91));
          setOcrStatus("Scanning image", `Recognizing text... ${percent}%`, percent);
        },
        onStatus: (message) => setOcrStatus("Scanning image", message, undefined),
      });

      if (detectedText) {
        appendDetectedText(detectedText);
        if (!documentTitle.value || documentTitle.value === "Converted Document") {
          documentTitle.value = file.name.replace(/\.[^.]+$/, "");
        }
        const providerLabel = {
          huggingface: "ML model",
          ocrspace: "OCR.space",
          tesseract: "local scanner",
        }[provider] ?? "scanner";
        setOcrStatus("Image text added", `Text recognized using ${providerLabel}.`, 100);
      } else {
        setOcrStatus(
          "No text found",
          "Use a straight, well-lit photo. Add a free API key for best results on Portuguese and handwriting.",
          0,
        );
      }
      return;
    }

    if ("TextDetector" in window) {
      const detector = new window.TextDetector();
      const bitmap = await createImageBitmap(file);
      const results = await detector.detect(bitmap);
      const detectedText = results.map((item) => item.rawValue).filter(Boolean).join("\n").trim();

      if (detectedText) {
        appendDetectedText(detectedText);
        setOcrStatus("Image text added", "The detected text was added to the editor.", 100);
      } else {
        setOcrStatus("No text found", "Try a sharper image with higher contrast.", 0);
      }
      return;
    }

    setOcrStatus(
      "OCR unavailable",
      "Connect to the internet and reload the app so the scanner library can load.",
      0,
    );
  } catch (error) {
    const detail = error?.message ? ` ${error.message}` : "";
    setOcrStatus(
      "Image scan failed",
      `Could not read this image.${detail} Add a free key from ocr.space or Hugging Face for better accuracy.`,
      0,
    );
  }
});

document.querySelector("#downloadDoc").addEventListener("click", () => {
  downloadFile(`${exportBaseName()}.doc`, buildDocumentHtml({ standalone: true }), "application/msword;charset=utf-8");
});

document.querySelector("#downloadHtml").addEventListener("click", () => {
  downloadFile(`${exportBaseName()}.html`, buildDocumentHtml({ standalone: true }), "text/html;charset=utf-8");
});

document.querySelector("#downloadTxt").addEventListener("click", () => {
  downloadFile(`${exportBaseName()}.txt`, plainText(), "text/plain;charset=utf-8");
});

document.querySelector("#downloadMd").addEventListener("click", () => {
  downloadFile(`${exportBaseName()}.md`, markdownText(), "text/markdown;charset=utf-8");
});

document.querySelector("#printPdf").addEventListener("click", () => {
  window.print();
});

sourceText.value = sampleText;
updatePreview();
