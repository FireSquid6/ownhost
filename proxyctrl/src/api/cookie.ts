import { Elysia } from "elysia"

export const cookiePlugin = new Elysia()
  .derive({ as: "global" },(ctx) => {
    const makeCookie = (name: string, data: string, expires: Date) => {
      const url = new URL(ctx.request.url);
      let cookie = `${name}=${data}; Path=/; Date=${expires.toUTCString()}; SameSite=Strict`

      if (url.protocol === "https") {
        cookie += '; Secure';
      }
      return cookie;
    }

    const setSession = (token: string, expires: Date) => {
      const cookie = makeCookie("session", token, expires);
      ctx.set.headers["set-cookie"] = cookie;
    }

    const removeSessionCookie = () => {
      // set it as a new expired date
      const date = new Date();
      date.setFullYear(2000);
      const cookie = makeCookie("session", "", date);
      ctx.set.headers["set-cookie"] = cookie;

    }

    const getSessionCookie = () => {
      const cookie = ctx.cookie["session"]?.value;
      return typeof cookie === "string" ? cookie : null;
    }

    const getSessionToken = () => {
      const cookie = getSessionCookie();
      if (cookie !== null) {
        return cookie;
      }

      const authHeader = ctx.headers["Authorization"];

      if (!authHeader) {
        return null;
      }

      const match = authHeader.trim().match(/^Bearer\s+(\S+)$/i);
      return match && match[1] !== undefined ? match[1] : null;
    }


    return {
      makeCookie,
      setSession,
      getSessionCookie,
      getSessionToken,
      removeSessionCookie,
    }
  })
