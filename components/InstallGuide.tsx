"use client";
// Nút "Thêm vào màn hình chính".
// - Chrome Android đủ điều kiện: bấm là hiện hộp "Cài đặt ứng dụng".
// - Samsung Internet / iPhone Safari: trình duyệt không cho trang tự mở hộp
//   cài, nên hiện hướng dẫn đúng menu của từng trình duyệt.
// - Mở trong Zalo/Facebook/Messenger: không cài được, phải "Mở bằng trình
//   duyệt" trước — hiện cảnh báo ngay, khỏi bấm rồi không thấy gì.
import { useEffect, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

type BrowserKind =
  | "zalo"
  | "inapp"
  | "samsung"
  | "ios"
  | "chrome-android"
  | "other";

function detectBrowser(): BrowserKind {
  const ua = navigator.userAgent || "";
  if (/Zalo/i.test(ua)) return "zalo";
  if (/FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\//i.test(ua)) return "inapp";
  if (/SamsungBrowser/i.test(ua)) return "samsung";
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIos) return "ios";
  if (/Android/i.test(ua) && /Chrome|CriOS|EdgA/i.test(ua))
    return "chrome-android";
  return "other";
}

function getCapturedPrompt(): InstallPromptEvent | null {
  const w = window as unknown as {
    __lopInstallPrompt?: InstallPromptEvent | null;
  };
  return w.__lopInstallPrompt ?? null;
}

export default function InstallGuide() {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(
    null
  );
  const [showGuide, setShowGuide] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [browser, setBrowser] = useState<BrowserKind>("other");
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as { standalone?: boolean }).standalone === true;
    setInstalled(standalone);
    const kind = detectBrowser();
    setBrowser(kind);
    // Trong Zalo/Facebook thì hiện cảnh báo sẵn, không chờ bấm.
    if (kind === "zalo" || kind === "inapp") setShowGuide(true);
    setPromptEvent(getCapturedPrompt());
    const onReady = () => setPromptEvent(getCapturedPrompt());
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener("lop-install-ready", onReady);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("lop-install-ready", onReady);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return null;

  const inApp = browser === "zalo" || browser === "inapp";

  async function install() {
    const ev = promptEvent ?? getCapturedPrompt();
    if (ev && !inApp) {
      try {
        await ev.prompt();
        const choice = await ev.userChoice.catch(() => null);
        if (choice?.outcome === "accepted") {
          setInstalled(true);
          return;
        }
        setMessage(
          "Em vừa đóng hộp cài đặt. Muốn cài lại thì bấm nút này lần nữa, hoặc làm theo hướng dẫn dưới đây nhé."
        );
      } catch {
        setMessage(
          "Trình duyệt chưa mở được hộp cài đặt, em làm theo hướng dẫn dưới đây nhé."
        );
      }
      setPromptEvent(null);
      (window as unknown as { __lopInstallPrompt?: unknown }).__lopInstallPrompt =
        null;
      setShowGuide(true);
    } else {
      setShowGuide((v) => !v);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span style={{ display: "inline-block", maxWidth: "100%" }}>
      <button className="btn" onClick={() => void install()}>
        {promptEvent && !inApp
          ? "📲 Cài app Lớp của em"
          : "📲 Thêm vào màn hình chính"}
      </button>
      {message && (
        <span className="muted" style={{ display: "block", marginTop: "0.4rem" }}>
          {message}
        </span>
      )}
      {showGuide && (
        <span
          className="card"
          style={{
            display: "block",
            marginTop: "0.5rem",
            textAlign: "left",
            maxWidth: 560,
          }}
        >
          {inApp ? (
            <>
              <strong>
                ⚠️ Em đang mở trang trong {browser === "zalo" ? "Zalo" : "ứng dụng khác"} —
                trong này không thêm vào màn hình chính được.
              </strong>
              <br />
              Bấm nút <strong>⋮</strong> (hoặc <strong>…</strong>) góc trên bên
              phải → chọn <strong>“Mở bằng trình duyệt”</strong> (Chrome trên
              Android, Safari trên iPhone). Trang mở lại trong trình duyệt rồi
              bấm <strong>“Thêm vào màn hình chính”</strong> là cài được.
              <br />
              <button
                className="btn btn-sm"
                style={{ marginTop: "0.5rem" }}
                onClick={() => void copyLink()}
              >
                🔗 Sao chép địa chỉ trang
              </button>{" "}
              {copied && (
                <span className="muted">
                  Đã chép! Em mở Chrome/Safari, dán địa chỉ vào rồi cài nhé.
                </span>
              )}
            </>
          ) : (
            <>
              <strong>Đặt biểu tượng lớp học lên màn hình điện thoại:</strong>
              {browser === "samsung" && (
                <>
                  <br />
                  📱 <strong>Samsung Internet (máy Samsung):</strong> bấm nút{" "}
                  <strong>≡</strong> (ba gạch, góc dưới bên phải) →{" "}
                  <strong>Thêm trang vào</strong> →{" "}
                  <strong>Màn hình chính</strong> → <strong>Thêm</strong>.
                </>
              )}
              {browser === "chrome-android" && (
                <>
                  <br />
                  📱 <strong>Chrome (Android):</strong> bấm nút{" "}
                  <strong>⋮</strong> góc trên bên phải →{" "}
                  <strong>Cài đặt ứng dụng</strong> (hoặc{" "}
                  <strong>Thêm vào Màn hình chính</strong>) →{" "}
                  <strong>Cài đặt/Thêm</strong>. Nếu chưa thấy dòng này, em đóng
                  trang mở lại một lần rồi thử lại nhé.
                </>
              )}
              {browser === "ios" && (
                <>
                  <br />
                  🍎 <strong>iPhone (Safari):</strong> bấm nút{" "}
                  <strong>Chia sẻ</strong> (hình vuông có mũi tên lên) → kéo
                  xuống chọn <strong>Thêm vào MH chính</strong> →{" "}
                  <strong>Thêm</strong>.
                </>
              )}
              {browser === "other" && (
                <>
                  <br />
                  📱 <strong>Android (Chrome):</strong> bấm nút{" "}
                  <strong>⋮</strong> góc trên bên phải →{" "}
                  <strong>Cài đặt ứng dụng</strong> (hoặc{" "}
                  <strong>Thêm vào Màn hình chính</strong>) →{" "}
                  <strong>Thêm</strong>.
                  <br />
                  📱 <strong>Samsung Internet:</strong> bấm nút{" "}
                  <strong>≡</strong> góc dưới bên phải →{" "}
                  <strong>Thêm trang vào</strong> →{" "}
                  <strong>Màn hình chính</strong> → <strong>Thêm</strong>.
                  <br />
                  🍎 <strong>iPhone (Safari):</strong> bấm nút{" "}
                  <strong>Chia sẻ</strong> →{" "}
                  <strong>Thêm vào MH chính</strong> → <strong>Thêm</strong>.
                </>
              )}
              <br />
              <span className="muted">
                Xong rồi, lần sau em chỉ bấm biểu tượng “Lớp của em” là vào
                thẳng, không cần gõ địa chỉ nữa.
              </span>
            </>
          )}
        </span>
      )}
    </span>
  );
}
