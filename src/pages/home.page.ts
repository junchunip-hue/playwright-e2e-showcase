import type { Page } from '@playwright/test';

import { HomeModule } from '../modules/home.module';

/** Page layer: what a user does on the product catalogue. Java twin: pages/HomePage.java. */
export class HomePage {
  /** The locators, for the steps' and specs' assertions. */
  readonly ui: HomeModule;

  constructor(private readonly page: Page) {
    this.ui = new HomeModule(page);
  }

  async open(): Promise<void> {
    await this.page.goto('/');
  }

  async reload(): Promise<void> {
    await this.page.reload();
  }

  /** Waits for the search API response so the result list is stable before assertions. */
  async search(term: string): Promise<void> {
    await this.ui.searchInput.fill(term);
    await Promise.all([
      this.page.waitForResponse((res) => res.url().includes('/products/search') && res.ok()),
      this.ui.searchSubmit.click(),
    ]);
  }

  /** Submits a search and waits for its response, whatever the status (for tests that make the search fail). */
  async submitSearch(term: string): Promise<void> {
    await this.ui.searchInput.fill(term);
    await Promise.all([
      this.page.waitForResponse((res) => new URL(res.url()).pathname.endsWith('/products/search')),
      this.ui.searchSubmit.click(),
    ]);
  }

  /**
   * Opens the catalogue and waits until it is complete: the products and the sidebar's category and brand filters,
   * which arrive by separate requests. For checks of the whole page (N1 visual, N2 accessibility), so a screenshot or
   * an axe scan never sees a half-loaded sidebar.
   */
  async openComplete(): Promise<void> {
    await this.open();
    await this.ui.productNames.first().waitFor();
    await this.ui.categoryFilters.first().waitFor();
    await this.ui.brandFilters.first().waitFor();
  }

  /** The product names in the result list, trimmed. */
  async productNames(): Promise<string[]> {
    return (await this.ui.productNames.allTextContents()).map((n) => n.trim());
  }
}
