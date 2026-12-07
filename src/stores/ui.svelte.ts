import type { PhotoDto } from "./api";

export type ToastType = "info" | "success" | "error";

export interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

class UiStore {
  sidebarOpen = $state(true);
  adminMode = $state(false);
  theme = $state<"light" | "dark">("light");
  aboutOpen = $state(false);
  welcomeOpen = $state(false);
  toasts = $state<ToastItem[]>([]);
  lightboxOpen = $state(false);
  lightboxPhotos = $state<PhotoDto[]>([]);
  lightboxIndex = $state(0);

  private nextToastId = 1;

  initTheme() {
    try {
      const saved = localStorage.getItem("springatlas.theme");
      if (saved === "dark" || saved === "light") {
        this.theme = saved;
      }
      document.documentElement.dataset.theme = this.theme;

      const seenWelcome = localStorage.getItem("springatlas.welcome.seen");
      if (!seenWelcome) {
        this.welcomeOpen = true;
      }
    } catch {
      // ignore storage errors
    }
  }

  toggleTheme() {
    this.theme = this.theme === "dark" ? "light" : "dark";
    try {
      document.documentElement.dataset.theme = this.theme;
      localStorage.setItem("springatlas.theme", this.theme);
    } catch {
      // ignore
    }
  }

  dismissWelcome() {
    this.welcomeOpen = false;
    try {
      localStorage.setItem("springatlas.welcome.seen", "1");
    } catch {
      // ignore
    }
  }

  toggleSidebar() {
    this.sidebarOpen = !this.sidebarOpen;
  }

  openSidebar() {
    this.sidebarOpen = true;
  }

  closeSidebar() {
    this.sidebarOpen = false;
  }

  pushToast(message: string, type: ToastType = "info", durationMs = 3200) {
    const id = this.nextToastId++;
    this.toasts = [...this.toasts, { id, message, type }];
    setTimeout(() => {
      this.dismissToast(id);
    }, durationMs);
  }

  dismissToast(id: number) {
    this.toasts = this.toasts.filter((t) => t.id !== id);
  }

  openLightbox(photos: PhotoDto[], index = 0) {
    if (photos.length === 0) return;
    this.lightboxPhotos = photos;
    this.lightboxIndex = Math.max(0, Math.min(index, photos.length - 1));
    this.lightboxOpen = true;
  }

  closeLightbox() {
    this.lightboxOpen = false;
  }

  nextPhoto() {
    if (this.lightboxPhotos.length === 0) return;
    this.lightboxIndex = (this.lightboxIndex + 1) % this.lightboxPhotos.length;
  }

  prevPhoto() {
    if (this.lightboxPhotos.length === 0) return;
    this.lightboxIndex =
      (this.lightboxIndex - 1 + this.lightboxPhotos.length) % this.lightboxPhotos.length;
  }
}

export const uiStore = new UiStore();
