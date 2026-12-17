import { connect } from "cloudflare:sockets";
import { createContactApp } from "./app.js";

const app = createContactApp({ connectFn: connect });

export default {
  fetch(request, env) {
    return app.fetch(request, env);
  },
};
