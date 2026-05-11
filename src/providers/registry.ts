/**
 * Provider Registry
 * Central registry for all LLM providers.
 * Resolves the active provider from config and manages registration.
 */

import { ConfigError } from '../errors.js';
import type { IModelProvider } from './types.js';

class ProviderRegistry {
  private providers = new Map<string, IModelProvider>();
  private activeProvider: IModelProvider | null = null;

  /**
   * Register a provider. Idempotent — re-registering the same id replaces the old entry.
   */
  register(provider: IModelProvider): void {
    this.providers.set(provider.id, provider);
  }

  /**
   * Resolve and activate the provider identified by `providerId`.
   * Validates config and caches the active provider.
   * Throws ConfigError if the provider is unknown or misconfigured.
   */
  activate(providerId: string): IModelProvider {
    const provider = this.providers.get(providerId.toLowerCase());
    if (!provider) {
      const available = [...this.providers.keys()].join(', ');
      throw new ConfigError(
        `Unknown provider "${providerId}". Available providers: ${available}`
      );
    }
    provider.validateConfig();
    this.activeProvider = provider;
    return provider;
  }

  /**
   * Get the currently active provider.
   * Throws if activate() has not been called yet.
   */
  getActive(): IModelProvider {
    if (!this.activeProvider) {
      throw new Error(
        'No active provider. Call ProviderRegistry.activate() first.'
      );
    }
    return this.activeProvider;
  }

  /**
   * Get a provider by id without activating it.
   */
  get(providerId: string): IModelProvider | undefined {
    return this.providers.get(providerId.toLowerCase());
  }

  /**
   * List all registered provider ids.
   */
  list(): string[] {
    return [...this.providers.keys()];
  }

  /**
   * Reset the registry (for testing).
   */
  reset(): void {
    this.providers.clear();
    this.activeProvider = null;
  }
}

/** Singleton registry instance */
export const providerRegistry = new ProviderRegistry();
