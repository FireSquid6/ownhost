import { Elysia, t } from "elysia";
import { cookiePlugin } from "./cookie";
import { getSessionWithToken, createUser } from "@/db/auth";
import { userExists, validateEmail, validatePassword, createSession, validateResetToken, resetPassword, createResetToken, deleteSesssion } from "@/db/auth";
import { sendResetEmail } from "@/email";


export const authPlugin = new Elysia({ name: "auth" })
  .use(cookiePlugin)
  .derive({ as: "global"}, ({ getSessionToken, set }) => {
    return {
      forceAuthenticated: async () => {
        const token = getSessionToken();

        if (!token) {
          set.status = 401;
          throw new Error("Not signed in. No token (provide in either header or cookie)");
        }

        const session = await getSessionWithToken(token);

        if (!session) {
          set.status = 401;
          throw new Error("Not signed in.");
        }

        if (session.session.expiresAt <= new Date()) {
          set.status = 401;
          throw new Error("Not signed in. Session expired");
        }

        return session;
      },
      getAuthStatus: async () => {
        const token = getSessionToken();

        if (!token) {
          return null;
        }

        return await getSessionWithToken(token);
      },
    }
  })
  .post("/api/users", async ({ body, status }) => {
    if (await userExists(body.email)) {
      return status("Bad Request", "Username or email already taken. Try a different one.");
    }

    const errors = [validateEmail(body.email), validatePassword(body.password)];

    if (errors.length !== 0) {
      return status("Bad Request", `Validation error: ${errors.join(", ")}`);
    }


    const hashedPassword = Bun.password.hashSync(body.password)
    // TODO - configure whether to automatically verify or not
    const user = await createUser(body.email, hashedPassword, true);
    return status(200, user);

  }, {
    body: t.Object({
      email: t.String(),
      password: t.String(),
    })
  })
  .post("/api/sessions", async ({ body, status, setSession }) => {
    const session = await createSession(body.email, body.password);

    if (session === null) {
      await new Promise((r) => setTimeout(r, 2000));
      return status("Bad Request", "Invalid email or password");
    }

    setSession(session.session.token, session.session.expiresAt);

    return session.session;
  }, {
    body: t.Object({
      email: t.String(),
      password: t.String(),
    })
  })
  .post("/api/signout", async ({ forceAuthenticated,  removeSessionCookie }) => {
    const { session } = await forceAuthenticated();

    await deleteSesssion(session.token);
    removeSessionCookie();

  })
  .get("/api/whoami", async ({ getAuthStatus }) => {
    const auth = await getAuthStatus();

    if (auth === null) {
      return null;
    }
    const { user } = auth;
    return {
      verified: user.verified,
      email: user.email,
    }
  })
  // TODO later--we need a password reset system
  // .post("/api/forgotpassword", async ({ body, status, request, store: { config } }) => {
  //   const returnString = "If the user exists, a reset token will be emailed";
  //   const token = await createResetToken(body.email);
  //
  //   if (token === null) {
  //     return returnString;
  //   }
  //
  //   if (config.emailToken !== null) {
  //     const link = `${new URL(request.url).host}/reset?code=${token}`
  //
  //     console.log("Sending password reset to", body.email);
  //     const error = await sendResetEmail(config.emailToken, body.email, link);
  //
  //     if (error !== null) {
  //       return status(500, `Email error: ${error.name} - ${error.message}`);
  //     }
  //   } else {
  //     console.log("No way to email:", token);
  //   }
  //   return returnString;
  // }, {
  //   body: t.Object({
  //     email: t.String(),
  //   }),
  // })
  .post("/api/passwordreset", async ({ body, status  }) => {
    const username = await validateResetToken(body.token);

    if (username === null) {
      // we wait to avoid someone repeatedly guessing so
      // we make them wait if the guess is wrong
      await new Promise((r) => setTimeout(r, 2000));
      return status(400, "Reset token not found");
    }

    const valid = validatePassword(body.newPassword);
    if (typeof valid === "string") {
      return status(400, "Password invalid: " + valid);
    }

    const hashedPassword = Bun.password.hashSync(body.newPassword);
    await resetPassword(username, hashedPassword);
  }, {
    body: t.Object({
      token: t.String(),
      newPassword: t.String(),
    })
  })

