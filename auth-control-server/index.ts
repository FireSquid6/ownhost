import { randomBytes } from "crypto";

interface Region {
  id: string;
  host: string;
  port: number;
  load: number;
}

interface Token {
  value: string;
  subdomain: string;
  regionId: string;
  expiresAt: Date;
}

interface RegisterRequest {
  subdomain: string;
  preferred_region?: string;
}

interface ValidateRequest {
  token: string;
}

interface FRPAuthRequest {
  version: string;
  op: string;
  content: {
    user: {
      token: string;
    };
    proxy_name?: string;
  };
}

class AuthServer {
  private regions: Map<string, Region>;
  private tokens: Map<string, Token>;
  private apiKeys: Set<string>;

  constructor() {
    this.regions = new Map([
      ["us-east", { id: "us-east", host: "us-east.mydomain.com", port: 7000, load: 0 }],
      ["us-west", { id: "us-west", host: "us-west.mydomain.com", port: 7000, load: 0 }],
      ["eu-central", { id: "eu-central", host: "eu-central.mydomain.com", port: 7000, load: 0 }],
      ["ap-southeast", { id: "ap-southeast", host: "ap-southeast.mydomain.com", port: 7000, load: 0 }],
    ]);
    this.tokens = new Map();
    this.apiKeys = new Set(["sk_test_123456"]);
  }

  private validateAPIKey(key: string): boolean {
    return this.apiKeys.has(key);
  }

  private selectRegion(preferred?: string): Region {
    if (preferred && this.regions.has(preferred)) {
      return this.regions.get(preferred)!;
    }

    let selected: Region | null = null;
    let minLoad = Infinity;

    for (const region of this.regions.values()) {
      if (region.load < minLoad) {
        minLoad = region.load;
        selected = region;
      }
    }

    return selected!;
  }

  private generateToken(): string {
    return randomBytes(32).toString("hex");
  }

  async handleRegister(req: Request): Promise<Response> {
    const apiKey = req.headers.get("Authorization");
    if (!apiKey || !this.validateAPIKey(apiKey)) {
      return new Response("Invalid API key", { status: 401 });
    }

    const body = await req.json() as RegisterRequest;
    const region = this.selectRegion(body.preferred_region);
    const token = this.generateToken();

    region.load++;

    const tokenData: Token = {
      value: token,
      subdomain: body.subdomain,
      regionId: region.id,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    };

    this.tokens.set(token, tokenData);

    return Response.json({
      token,
      region: region.id,
      host: region.host,
      port: region.port,
      subdomain: body.subdomain,
    });
  }

  async handleValidate(req: Request): Promise<Response> {
    const body = await req.json() as ValidateRequest;
    const token = this.tokens.get(body.token);

    if (!token || new Date() > token.expiresAt) {
      return new Response("Invalid or expired token", { status: 401 });
    }

    return Response.json(token);
  }

  async handleFRPAuth(req: Request): Promise<Response> {
    const body = await req.json() as FRPAuthRequest;
    const tokenValue = body.content.user.token;
    const token = this.tokens.get(tokenValue);

    if (!token || new Date() > token.expiresAt) {
      return Response.json({
        reject: true,
        reject_reason: "invalid or expired token",
      });
    }

    return Response.json({
      reject: false,
      unchange: true,
    });
  }

  async handleRegions(req: Request): Promise<Response> {
    return Response.json(Object.fromEntries(this.regions));
  }

  async handleRevoke(req: Request): Promise<Response> {
    const apiKey = req.headers.get("Authorization");
    if (!apiKey || !this.validateAPIKey(apiKey)) {
      return new Response("Invalid API key", { status: 401 });
    }

    const body = await req.json() as { token: string };
    const token = this.tokens.get(body.token);

    if (token) {
      const region = this.regions.get(token.regionId);
      if (region) {
        region.load--;
      }
      this.tokens.delete(body.token);
    }

    return Response.json({ success: true });
  }
}

const server = new AuthServer();

const app = Bun.serve({
  port: 8000,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/register" && req.method === "POST") {
      return server.handleRegister(req);
    }

    if (url.pathname === "/validate" && req.method === "POST") {
      return server.handleValidate(req);
    }

    if (url.pathname === "/frp/auth" && req.method === "POST") {
      return server.handleFRPAuth(req);
    }

    if (url.pathname === "/regions" && req.method === "GET") {
      return server.handleRegions(req);
    }

    if (url.pathname === "/revoke" && req.method === "POST") {
      return server.handleRevoke(req);
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`Auth server listening on port ${app.port}`);onsole.log("Hello via Bun!");
