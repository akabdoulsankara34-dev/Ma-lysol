declare module 'qz-tray' {
  export interface QzConnectOptions {
    retries?: number;
    delay?: number;
    host?: string;
    usingSecure?: boolean;
    port?: {
      secure?: number[];
      insecure?: number[];
    };
  }

  export interface QzConfigOptions {
    copies?: number;
    size?: { width: number; height?: number | null } | null;
    units?: 'in' | 'mm' | 'cm';
    margins?: number | { top: number; right: number; bottom: number; left: number };
    scaleContent?: boolean;
    rasterize?: boolean;
    colorType?: string;
    orientation?: 'portrait' | 'landscape' | null;
  }

  export interface QzPrintDataItem {
    type: 'pixel' | 'raw';
    format?: 'html' | 'image' | 'pdf' | 'command' | 'file' | 'plain' | 'base64' | 'hex';
    flavor?: 'plain' | 'file' | 'base64' | 'hex';
    data: string;
    options?: Record<string, any>;
  }

  const qz: {
    websocket: {
      isActive: () => boolean;
      connect: (options?: QzConnectOptions) => Promise<void>;
      disconnect: () => Promise<void>;
      setClosedCallbacks: (callback: (evt: any) => void) => void;
    };
    printers: {
      find: (query?: string) => Promise<string | string[]>;
      getDefault: () => Promise<string>;
    };
    configs: {
      create: (printer: string | null, options?: QzConfigOptions) => any;
    };
    print: (config: any, data: Array<string | QzPrintDataItem>) => Promise<void>;
    security: {
      setCertificatePromise: (
        promise: (resolve: (cert?: string) => void, reject: (err?: any) => void) => void,
        options?: { rejectOnFailure?: boolean }
      ) => void;
      setSignaturePromise: (
        promise: (toSign: string) => (resolve: (sig?: string) => void, reject: (err?: any) => void) => void
      ) => void;
      setSignatureAlgorithm?: (algo: string) => void;
    };
    api: {
      getVersion: () => string;
      setPromiseType?: (resolver: any) => void;
    };
  };

  export default qz;
}
