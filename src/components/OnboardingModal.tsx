import { useEffect, useState } from "react";
import { Check, Download, FolderOpen } from "lucide-react";
import { getUiStrings, SUPPORTED_LANGUAGES } from "../lib/i18n";
import { pickFileDialog } from "../lib/tauriApi";
import type { BlenderInstallation, LanguagePackStatus } from "../types";

interface OnboardingModalProps {
  open: boolean;
  initialLanguage: string;
  languagePacks: LanguagePackStatus[];
  blenders: BlenderInstallation[];
  selectedBlenderPath: string;
  onAddManualPath: (executablePath: string) => Promise<string | null>;
  onComplete: (options: {
    language: string;
    selectedBlenderPath: string | null;
    downloadPack: boolean;
  }) => Promise<void>;
}

export function OnboardingModal({
  open,
  initialLanguage,
  languagePacks,
  blenders,
  selectedBlenderPath,
  onAddManualPath,
  onComplete,
}: OnboardingModalProps) {
  const [lang, setLang] = useState(initialLanguage || "en");
  const [chosenPath, setChosenPath] = useState(selectedBlenderPath);
  const [manualInput, setManualInput] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setLang(initialLanguage || "en");
      setChosenPath(selectedBlenderPath || blenders[0]?.executablePath || "");
      setError(null);
      setClosing(false);
    }
  }, [open, initialLanguage, selectedBlenderPath, blenders]);

  if (!open) return null;

  const ui = getUiStrings(lang);
  const packMap = new Map(languagePacks.map((p) => [p.code, p]));
  const selectedPack = packMap.get(lang);
  const needsPackDownload = lang !== "en" && !selectedPack?.installed;

  async function handleBrowse() {
    const picked = await pickFileDialog("Select Blender Executable", [
      { name: "Blender Executable", extensions: ["exe", "app", "*"] },
    ]);
    if (picked) {
      setManualInput(picked);
      setError(null);
    }
  }

  async function handleAddPath() {
    const trimmed = manualInput.trim();
    if (!trimmed) return;
    setChecking(true);
    setError(null);
    const err = await onAddManualPath(trimmed);
    setChecking(false);
    if (err) {
      setError(err);
    } else {
      setChosenPath(trimmed);
      setManualInput("");
    }
  }

  function handleStart() {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => {
      void onComplete({
        language: lang,
        selectedBlenderPath: chosenPath || blenders[0]?.executablePath || null,
        downloadPack: lang !== "en",
      });
    }, 300);
  }

  return (
    <div className={`modal-backdrop onboarding-backdrop${closing ? " closing" : ""}`}>
      <div className={`modal-card onboarding-card onboarding-centered${closing ? " closing" : ""}`}>
        <div className="onboarding-hero">
          <img src="/logo.png" alt="ABlend Manager" className="onboarding-logo" />
          <h2>{ui.welcomeTitle}</h2>
          <p>{ui.welcomeSub}</p>
        </div>

        {/* 1. Local Blender Path */}
        <div className="onboarding-section onboarding-section-center">
          <div className="onboarding-label onboarding-label-center">
            {ui.stepBlender}
          </div>

          {blenders.length > 0 ? (
            <div className="onboarding-blender-list">
              {blenders.map((b) => {
                const selected = chosenPath === b.executablePath;
                return (
                  <button
                    key={b.executablePath}
                    type="button"
                    className={`onboarding-blender-item ${selected ? "active" : ""}`}
                    onClick={() => setChosenPath(b.executablePath)}
                  >
                    <div className="onboarding-blender-info">
                      <strong>
                        Blender {b.version} ({b.source})
                      </strong>
                      <span className="blender-path">{b.executablePath}</span>
                    </div>
                    {selected && <Check size={16} strokeWidth={2.4} />}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="modal-empty">{ui.noBlender}</div>
          )}

          <div className="modal-add-row" style={{ marginTop: 8, width: "100%" }}>
            <input
              type="text"
              className="search-input"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              placeholder="C:\Program Files\Blender Foundation\Blender 5.3\blender.exe"
            />
            <button
              type="button"
              className="btn btn-with-icon"
              onClick={() => void handleBrowse()}
            >
              <FolderOpen size={14} strokeWidth={1.8} />
              <span>{ui.browse}</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={checking || !manualInput.trim()}
              onClick={() => void handleAddPath()}
            >
              {checking ? ui.checking : ui.add}
            </button>
          </div>
          {error && <div className="modal-error">{error}</div>}
        </div>

        {/* 2. Language & Language Pack Dropdown */}
        <div className="onboarding-section onboarding-section-center">
          <div className="onboarding-label onboarding-label-center">
            {ui.stepLang}
          </div>
          <select
            className="select-input onboarding-lang-select"
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label={ui.stepLang}
          >
            {SUPPORTED_LANGUAGES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.nativeName}
              </option>
            ))}
          </select>

        </div>

        <div className="onboarding-footer">
          <button
            type="button"
            className="btn btn-primary btn-full btn-with-icon btn-center"
            disabled={closing}
            onClick={handleStart}
          >
            {needsPackDownload && <Download size={15} strokeWidth={2} />}
            <span>{needsPackDownload ? ui.getStartedWithPack : ui.getStarted}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
