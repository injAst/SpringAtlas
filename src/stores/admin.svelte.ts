import {
  adminCheck,
  adminLogin,
  adminLogout,
  adminSetPassword,
  backupNow,
  type SpringFullDto,
} from "./api";
import { uiStore } from "./ui.svelte";

class AdminStore {
  hasPassword = $state(false);
  authenticated = $state(false);
  loginModalOpen = $state(false);

  // Режим постановки/перетаскивания маркера на карте при создании родника
  pickingLocation = $state(false);
  draftCoords = $state<{ lat: number; lon: number } | null>(null);

  // Форма создания / редактирования родника
  formOpen = $state(false);
  editingSpring = $state<SpringFullDto | null>(null);

  async check() {
    try {
      const status = await adminCheck();
      this.hasPassword = status.has_password;
      this.authenticated = status.authenticated;
      uiStore.adminMode = status.authenticated;
    } catch (err) {
      console.warn("admin_check недоступен:", err);
    }
  }

  openLoginModal() {
    this.loginModalOpen = true;
  }

  closeLoginModal() {
    this.loginModalOpen = false;
  }

  async setupPassword(password: string) {
    const status = await adminSetPassword(password);
    this.hasPassword = status.has_password;
    this.authenticated = status.authenticated;
    uiStore.adminMode = status.authenticated;
    this.loginModalOpen = false;
    uiStore.pushToast("Пароль установлен. Вы вошли в режим редактирования", "success");
  }

  async login(password: string) {
    const status = await adminLogin(password);
    this.hasPassword = status.has_password;
    this.authenticated = status.authenticated;
    uiStore.adminMode = status.authenticated;
    this.loginModalOpen = false;
    uiStore.pushToast("Вход выполнен: режим редактирования активен", "success");
  }

  async logout() {
    try {
      const status = await adminLogout();
      this.hasPassword = status.has_password;
      this.authenticated = status.authenticated;
      uiStore.adminMode = false;
      this.cancelCreation();
      uiStore.pushToast("Вы вышли из режима администратора", "info");
    } catch (err) {
      uiStore.pushToast(`Ошибка выхода: ${err}`, "error");
    }
  }

  async triggerBackup() {
    try {
      const path = await backupNow();
      const shortName = path.split(/[\\/]/).pop() ?? path;
      uiStore.pushToast(`Бэкап создан: ${shortName}`, "success");
    } catch (err) {
      uiStore.pushToast(`Ошибка создания бэкапа: ${err}`, "error");
    }
  }

  startCreateFlow() {
    if (!this.authenticated) {
      this.openLoginModal();
      return;
    }
    this.editingSpring = null;
    this.formOpen = false;
    this.draftCoords = null;
    this.pickingLocation = true;
    uiStore.pushToast("Кликните на карте, чтобы поставить маркер нового родника", "info", 4200);
  }

  setPickedLocation(lat: number, lon: number) {
    this.draftCoords = {
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
    };
    this.pickingLocation = false;
    this.formOpen = true;
  }

  updateDraftCoords(lat: number, lon: number) {
    this.draftCoords = {
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
    };
  }

  openEditForm(spring: SpringFullDto) {
    if (!this.authenticated) {
      this.openLoginModal();
      return;
    }
    this.pickingLocation = false;
    this.editingSpring = spring;
    this.draftCoords = { lat: spring.spring.lat, lon: spring.spring.lon };
    this.formOpen = true;
  }

  cancelCreation() {
    this.pickingLocation = false;
    this.formOpen = false;
    this.editingSpring = null;
    this.draftCoords = null;
  }
}

export const adminStore = new AdminStore();
