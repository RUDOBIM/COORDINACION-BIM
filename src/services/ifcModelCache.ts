/**
 * Cache en memoria persistente de modelos IFC cargados.
 * Permite conservar los archivos IFC (ArrayBuffers, nombres, metadatos)
 * aunque el usuario cambie de pestaña, modo de vista o ventana en la aplicación.
 */

export interface CachedIfcFile {
  id: string;
  name: string;
  size: number;
  buffer: ArrayBuffer;
  guidCount: number;
  lastLoaded: number;
}

class IFCModelCacheService {
  private cache: Map<string, CachedIfcFile> = new Map();
  private listeners: Set<() => void> = new Set();

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((cb) => {
      try {
        cb();
      } catch (e) {
        console.error('Error in IFC cache listener:', e);
      }
    });
  }

  public async addFile(file: File, guidCount: number = 0): Promise<CachedIfcFile> {
    const buffer = await file.arrayBuffer();
    const cached: CachedIfcFile = {
      id: `${file.name}_${file.size}_${file.lastModified}`,
      name: file.name,
      size: file.size,
      buffer,
      guidCount,
      lastLoaded: Date.now(),
    };

    this.cache.set(cached.id, cached);
    this.notify();
    return cached;
  }

  public updateGuidCount(name: string, count: number) {
    for (const [, item] of this.cache) {
      if (item.name === name) {
        item.guidCount = count;
      }
    }
    this.notify();
  }

  public getFiles(): CachedIfcFile[] {
    return Array.from(this.cache.values());
  }

  public hasFiles(): boolean {
    return this.cache.size > 0;
  }

  public removeFile(id: string) {
    this.cache.delete(id);
    this.notify();
  }

  public clear() {
    this.cache.clear();
    this.notify();
  }

  public getTotalSize(): number {
    let total = 0;
    for (const [, item] of this.cache) {
      total += item.size;
    }
    return total;
  }
}

export const ifcModelCache = new IFCModelCacheService();
