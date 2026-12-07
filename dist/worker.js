// node_modules/hono/dist/http-exception.js
var HTTPException = class extends Error {
  res;
  status;
  /**
  * Creates an instance of `HTTPException`.
  * @param status - HTTP status code for the exception. Defaults to 500.
  * @param options - Additional options for the exception.
  */
  constructor(status = 500, options) {
    super(options?.message, { cause: options?.cause });
    this.res = options?.res;
    this.status = status;
  }
  /**
  * Returns the response object associated with the exception.
  * If a response object is not provided, a new response is created with the error message and status code.
  * @returns The response object.
  */
  getResponse() {
    if (this.res) return new Response(this.res.body, {
      status: this.status,
      headers: this.res.headers
    });
    return new Response(this.message, { status: this.status });
  }
};

// node_modules/hono/dist/request/constants.js
var GET_MATCH_RESULT = Symbol();

// node_modules/hono/dist/utils/buffer.js
var bufferToFormData = (arrayBuffer, contentType) => {
  return new Response(arrayBuffer, { headers: { "Content-Type": contentType.replace(/^[^;]+/, (mediaType) => mediaType.toLowerCase()) } }).formData();
};

// node_modules/hono/dist/utils/body.js
var MAX_NESTED_OBJECTS = 1e4;
var isRawRequest = (request) => "headers" in request;
var parseBody = async (request, options = /* @__PURE__ */ Object.create(null)) => {
  const { all = false, dot = false } = options;
  const mediaType = (isRawRequest(request) ? request.headers : request.raw.headers).get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (mediaType === "multipart/form-data" || mediaType === "application/x-www-form-urlencoded") return parseFormData(request, {
    all,
    dot
  });
  return {};
};
async function parseFormData(request, options) {
  if (!isRawRequest(request) && request.bodyCache.formData) return convertFormDataToBodyData(await request.bodyCache.formData, options);
  const headers = isRawRequest(request) ? request.headers : request.raw.headers;
  const arrayBuffer = await request.arrayBuffer();
  const formDataPromise = bufferToFormData(arrayBuffer, headers.get("Content-Type") || "");
  if (!isRawRequest(request)) request.bodyCache.formData = formDataPromise;
  const formData = await formDataPromise;
  if (formData) return convertFormDataToBodyData(formData, options);
  return {};
}
function convertFormDataToBodyData(formData, options) {
  const form = /* @__PURE__ */ Object.create(null);
  const nestingState = { count: 0 };
  formData.forEach((value, key) => {
    if (!(options.all || key.endsWith("[]"))) form[key] = value;
    else handleParsingAllValues(form, key, value);
  });
  if (options.dot) Object.entries(form).forEach(([key, value]) => {
    if (key.includes(".")) {
      handleParsingNestedValues(form, key, value, nestingState);
      delete form[key];
    }
  });
  return form;
}
var handleParsingAllValues = (form, key, value) => {
  if (form[key] !== void 0) {
    if (Array.isArray(form[key])) form[key].push(value);
    else form[key] = [form[key], value];
  } else if (!key.endsWith("[]")) form[key] = value;
  else form[key] = [value];
};
var handleParsingNestedValues = (form, key, value, state) => {
  if (/(?:^|\.)__proto__\./.test(key)) return;
  let nestedForm = form;
  const keys = key.split(".", 34);
  if (keys.length > 33) throwNestingLimitExceeded();
  keys.forEach((key2, index) => {
    if (index === keys.length - 1) nestedForm[key2] = value;
    else {
      if (!nestedForm[key2] || typeof nestedForm[key2] !== "object" || Array.isArray(nestedForm[key2]) || nestedForm[key2] instanceof File) {
        if (state.count++ >= MAX_NESTED_OBJECTS) throwNestingLimitExceeded();
        nestedForm[key2] = /* @__PURE__ */ Object.create(null);
      }
      nestedForm = nestedForm[key2];
    }
  });
};
var throwNestingLimitExceeded = () => {
  throw new Error("Nesting limit exceeded");
};

// node_modules/hono/dist/utils/url.js
var splitPath = (path) => {
  const paths = path.split("/");
  if (paths[0] === "") paths.shift();
  return paths;
};
var splitRoutingPath = (routePath2) => {
  const { groups, path } = extractGroupsFromPath(routePath2);
  const paths = splitPath(path);
  return replaceGroupMarks(paths, groups);
};
var extractGroupsFromPath = (path) => {
  const groups = [];
  path = path.replace(/\{[^}]+\}/g, (match2, index) => {
    const mark = `@${index}`;
    groups.push([mark, match2]);
    return mark;
  });
  return {
    groups,
    path
  };
};
var replaceGroupMarks = (paths, groups) => {
  for (let i = groups.length - 1; i >= 0; i--) {
    const [mark] = groups[i];
    for (let j = paths.length - 1; j >= 0; j--) if (paths[j].includes(mark)) {
      paths[j] = paths[j].replace(mark, groups[i][1]);
      break;
    }
  }
  return paths;
};
var patternCache = {};
var getPattern = (label, next) => {
  if (label === "*") return "*";
  const match2 = label.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
  if (match2) {
    const cacheKey = `${label}#${next}`;
    if (!patternCache[cacheKey]) {
      if (match2[2]) patternCache[cacheKey] = next && next[0] !== ":" && next[0] !== "*" ? [
        cacheKey,
        match2[1],
        new RegExp(`^${match2[2]}(?=/${next})`)
      ] : [
        label,
        match2[1],
        new RegExp(`^${match2[2]}$`)
      ];
      else patternCache[cacheKey] = [
        label,
        match2[1],
        true
      ];
    }
    return patternCache[cacheKey];
  }
  return null;
};
var tryDecode = (str, decoder) => {
  try {
    return decoder(str);
  } catch {
    return str.replace(/(?:%[0-9A-Fa-f]{2})+/g, (match2) => {
      try {
        return decoder(match2);
      } catch {
        return match2;
      }
    });
  }
};
var decodeURIWithPreservedPercent = (value) => decodeURI(value.includes("%25") ? value.replace(/%25/g, "%2525") : value);
var getPath = (request) => {
  const url = request.url;
  const start = url.indexOf("/", url.indexOf(":") + 4);
  let i = start;
  for (; i < url.length; i++) {
    const charCode = url.charCodeAt(i);
    if (charCode === 37) {
      const queryIndex = url.indexOf("?", i);
      const hashIndex = url.indexOf("#", i);
      const end = queryIndex === -1 ? hashIndex === -1 ? void 0 : hashIndex : hashIndex === -1 ? queryIndex : Math.min(queryIndex, hashIndex);
      const path = url.slice(start, end);
      const decoded = tryDecode(path, decodeURIWithPreservedPercent);
      if (/%(?![0-9A-Fa-f]{2})/.test(path)) {
        const rewritten = new URL("http://localhost");
        rewritten.pathname = decoded.replace(/[\\\t\n\r]/g, encodeURIComponent);
        if (tryDecode(rewritten.pathname, decodeURIWithPreservedPercent) !== decoded) return tryDecode(path.replace(/%(?![0-9A-Fa-f]{2})/g, "%25"), decodeURIWithPreservedPercent);
      }
      return decoded;
    } else if (charCode === 63 || charCode === 35) break;
  }
  return url.slice(start, i);
};
var getPathNoStrict = (request) => {
  const result = getPath(request);
  return result.length > 1 && result.at(-1) === "/" ? result.slice(0, -1) : result;
};
var mergePath = (base, sub, ...rest) => {
  if (rest.length) sub = mergePath(sub, ...rest);
  return `${base?.[0] === "/" ? "" : "/"}${base}${sub === "/" ? "" : `${base?.at(-1) === "/" ? "" : "/"}${sub?.[0] === "/" ? sub.slice(1) : sub}`}`;
};
var checkOptionalParameter = (path) => {
  if (path.charCodeAt(path.length - 1) !== 63 || !path.includes(":")) return null;
  const segments = path.split("/");
  const results = [];
  let basePath = "";
  segments.forEach((segment) => {
    if (segment !== "" && !/\:/.test(segment)) basePath += "/" + segment;
    else if (/\:/.test(segment)) {
      if (segment.charCodeAt(segment.length - 1) === 63) {
        if (results.length === 0 && basePath === "") results.push("/");
        else results.push(basePath);
        const optionalSegment = segment.slice(0, -1);
        basePath += "/" + optionalSegment;
        results.push(basePath);
      } else basePath += "/" + segment;
    }
  });
  return results.filter((v, i, a) => a.indexOf(v) === i);
};
var tryDecodeURIComponent = (str) => str.indexOf("%") !== -1 ? tryDecode(str, decodeURIComponent_) : str;
var _decodeURI = (value) => {
  if (value.indexOf("+") !== -1) value = value.replace(/\+/g, " ");
  return tryDecodeURIComponent(value);
};
var _getQueryParam = (url, key, multiple) => {
  const hashIndex = url.indexOf("#", 8);
  if (hashIndex !== -1) url = url.slice(0, hashIndex);
  let encoded;
  if (!multiple && key && !/[%+&=]/.test(key)) {
    const queryIndex = url.indexOf("?", 8);
    let keyIndex2 = queryIndex;
    if (keyIndex2 === -1) return;
    if (!url.startsWith(key, keyIndex2 + 1)) keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    while (keyIndex2 !== -1) {
      const trailingKeyCode = url.charCodeAt(keyIndex2 + key.length + 1);
      if (trailingKeyCode === 61 || trailingKeyCode === 38 || isNaN(trailingKeyCode)) {
        if (keyIndex2 > queryIndex && /(?:^|&)[^=&]*[%+]/.test(url.slice(queryIndex + 1, keyIndex2))) break;
        if (trailingKeyCode === 61) {
          const valueIndex = keyIndex2 + key.length + 2;
          const endIndex = url.indexOf("&", valueIndex);
          return _decodeURI(url.slice(valueIndex, endIndex === -1 ? void 0 : endIndex));
        }
        return "";
      }
      keyIndex2 = url.indexOf(`&${key}`, keyIndex2 + 1);
    }
    encoded = /[%+]/.test(url);
    if (!encoded) return;
  }
  const results = /* @__PURE__ */ Object.create(null);
  encoded ??= /[%+]/.test(url);
  let keyIndex = url.indexOf("?", 8);
  while (keyIndex !== -1) {
    const nextKeyIndex = url.indexOf("&", keyIndex + 1);
    let valueIndex = url.indexOf("=", keyIndex);
    if (valueIndex > nextKeyIndex && nextKeyIndex !== -1) valueIndex = -1;
    let name = url.slice(keyIndex + 1, valueIndex === -1 ? nextKeyIndex === -1 ? void 0 : nextKeyIndex : valueIndex);
    if (encoded) name = _decodeURI(name);
    keyIndex = nextKeyIndex;
    if (name === "") continue;
    let value;
    if (valueIndex === -1) value = "";
    else {
      value = url.slice(valueIndex + 1, nextKeyIndex === -1 ? void 0 : nextKeyIndex);
      if (encoded) value = _decodeURI(value);
    }
    if (multiple) {
      if (!(results[name] && Array.isArray(results[name]))) results[name] = [];
      results[name].push(value);
    } else results[name] ??= value;
  }
  return key ? results[key] : results;
};
var getQueryParam = _getQueryParam;
var getQueryParams = (url, key) => {
  return _getQueryParam(url, key, true);
};
var decodeURIComponent_ = decodeURIComponent;

// node_modules/hono/dist/request.js
var HonoRequest = class {
  /**
  * `.raw` can get the raw Request object.
  *
  * @see {@link https://hono.dev/docs/api/request#raw}
  *
  * @example
  * ```ts
  * // For Cloudflare Workers
  * app.post('/', async (c) => {
  *   const metadata = c.req.raw.cf?.hostMetadata?
  *   ...
  * })
  * ```
  */
  raw;
  #validatedData;
  #matchResult;
  routeIndex = 0;
  /**
  * `.path` can get the pathname of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#path}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const pathname = c.req.path // `/about/me`
  * })
  * ```
  */
  path;
  bodyCache = {};
  constructor(request, path = "/", matchResult = [[]]) {
    this.raw = request;
    this.path = path;
    this.#matchResult = matchResult;
  }
  param(key) {
    return key ? this.#getDecodedParam(key) : this.#getAllDecodedParams();
  }
  #getDecodedParam(key) {
    const paramKey = this.#matchResult[0][this.routeIndex]?.[1][key];
    const param = this.#getParamValue(paramKey);
    return param && tryDecodeURIComponent(param);
  }
  #getAllDecodedParams() {
    const decoded = {};
    const keys = Object.keys(this.#matchResult[0][this.routeIndex]?.[1] ?? {});
    for (const key of keys) {
      const value = this.#getParamValue(this.#matchResult[0][this.routeIndex][1][key]);
      if (value !== void 0) decoded[key] = tryDecodeURIComponent(value);
    }
    return decoded;
  }
  #getParamValue(paramKey) {
    return this.#matchResult[1] ? this.#matchResult[1][paramKey] : paramKey;
  }
  query(key) {
    return getQueryParam(this.url, key);
  }
  queries(key) {
    return getQueryParams(this.url, key);
  }
  header(name) {
    if (name) return this.raw.headers.get(name) ?? void 0;
    const headerData = /* @__PURE__ */ Object.create(null);
    this.raw.headers.forEach((value, key) => {
      headerData[key] = value;
    });
    return headerData;
  }
  async parseBody(options) {
    return parseBody(this, options);
  }
  #cachedBody = (key) => {
    const { bodyCache, raw: raw2 } = this;
    const cachedBody = bodyCache[key];
    if (cachedBody) return cachedBody;
    for (const anyCachedKey in bodyCache) return bodyCache[anyCachedKey].then((body) => {
      if (anyCachedKey === "json") body = JSON.stringify(body);
      const contentType = anyCachedKey === "formData" ? void 0 : raw2.headers.get("content-type");
      return new Response(body, { headers: contentType ? { "Content-Type": contentType } : void 0 })[key]();
    });
    return bodyCache[key] = raw2[key]();
  };
  /**
  * `.json()` can parse Request body of type `application/json`
  *
  * @see {@link https://hono.dev/docs/api/request#json}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.json()
  * })
  * ```
  */
  json() {
    return this.#cachedBody("text").then((text) => JSON.parse(text));
  }
  /**
  * `.text()` can parse Request body of type `text/plain`
  *
  * @see {@link https://hono.dev/docs/api/request#text}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.text()
  * })
  * ```
  */
  text() {
    return this.#cachedBody("text");
  }
  /**
  * `.arrayBuffer()` parse Request body as an `ArrayBuffer`
  *
  * @see {@link https://hono.dev/docs/api/request#arraybuffer}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.arrayBuffer()
  * })
  * ```
  */
  arrayBuffer() {
    return this.#cachedBody("arrayBuffer");
  }
  /**
  * `.bytes()` parses the request body as a `Uint8Array`.
  *
  * @see {@link https://hono.dev/docs/api/request#bytes}
  *
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.bytes()
  * })
  * ```
  */
  bytes() {
    return this.#cachedBody("arrayBuffer").then((buffer) => new Uint8Array(buffer));
  }
  /**
  * Parses the request body as a `Blob`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.blob();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#blob
  */
  blob() {
    return this.#cachedBody("blob");
  }
  /**
  * Parses the request body as `FormData`.
  * @example
  * ```ts
  * app.post('/entry', async (c) => {
  *   const body = await c.req.formData();
  * });
  * ```
  * @see https://hono.dev/docs/api/request#formdata
  */
  formData() {
    return this.#cachedBody("formData");
  }
  /**
  * Adds validated data to the request.
  *
  * @param target - The target of the validation.
  * @param data - The validated data to add.
  */
  addValidatedData(target, data) {
    (this.#validatedData ??= {})[target] = data;
  }
  valid(target) {
    return this.#validatedData?.[target];
  }
  /**
  * `.url` can get the request url strings.
  *
  * @see {@link https://hono.dev/docs/api/request#url}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const url = c.req.url // `http://localhost:8787/about/me`
  *   ...
  * })
  * ```
  */
  get url() {
    return this.raw.url;
  }
  /**
  * `.method` can get the method name of the request.
  *
  * @see {@link https://hono.dev/docs/api/request#method}
  *
  * @example
  * ```ts
  * app.get('/about/me', (c) => {
  *   const method = c.req.method // `GET`
  * })
  * ```
  */
  get method() {
    return this.raw.method;
  }
  get [GET_MATCH_RESULT]() {
    return this.#matchResult;
  }
  /**
  * `.matchedRoutes` can return a matched route in the handler
  *
  * @deprecated
  *
  * Use matchedRoutes helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#matchedroutes}
  *
  * @example
  * ```ts
  * app.use('*', async function logger(c, next) {
  *   await next()
  *   c.req.matchedRoutes.forEach(({ handler, method, path }, i) => {
  *     const name = handler.name || (handler.length < 2 ? '[handler]' : '[middleware]')
  *     console.log(
  *       method,
  *       ' ',
  *       path,
  *       ' '.repeat(Math.max(10 - path.length, 0)),
  *       name,
  *       i === c.req.routeIndex ? '<- respond from here' : ''
  *     )
  *   })
  * })
  * ```
  */
  get matchedRoutes() {
    return this.#matchResult[0].map(([[, route]]) => route);
  }
  /**
  * `.routePath` can retrieve the path registered within the handler
  *
  * @deprecated
  *
  * Use routePath helper defined in "hono/route" instead.
  *
  * @see {@link https://hono.dev/docs/api/request#routepath}
  *
  * @example
  * ```ts
  * app.get('/posts/:id', (c) => {
  *   return c.json({ path: c.req.routePath })
  * })
  * ```
  */
  get routePath() {
    return this.#matchResult[0].map(([[, route]]) => route)[this.routeIndex].path;
  }
};

// node_modules/hono/dist/utils/html.js
var HtmlEscapedCallbackPhase = {
  Stringify: 1,
  BeforeStream: 2,
  Stream: 3
};
var raw = (value, callbacks) => {
  const escapedString = new String(value);
  escapedString.isEscaped = true;
  escapedString.callbacks = callbacks;
  return escapedString;
};
var resolveCallback = async (str, phase, preserveCallbacks, context, buffer) => {
  if (typeof str === "object" && !(str instanceof String)) {
    if (!(str instanceof Promise)) str = str.toString();
    if (str instanceof Promise) str = await str;
  }
  const callbacks = str.callbacks;
  if (!callbacks?.length) return Promise.resolve(str);
  if (buffer) buffer[0] += str;
  else buffer = [str];
  const resStr = Promise.all(callbacks.map((c) => c({
    phase,
    buffer,
    context
  }))).then((res) => Promise.all(res.filter(Boolean).map((str2) => resolveCallback(str2, phase, false, context, buffer))).then(() => buffer[0]));
  if (preserveCallbacks) return raw(await resStr, callbacks);
  else return resStr;
};

// node_modules/hono/dist/context.js
var TEXT_PLAIN = "text/plain; charset=UTF-8";
var setDefaultContentType = (contentType, headers) => {
  return {
    "Content-Type": contentType,
    ...headers
  };
};
var createResponseInstance = (body, init) => new Response(body, init);
var Context = class {
  #rawRequest;
  #req;
  /**
  * `.env` can get bindings (environment variables, secrets, KV namespaces, D1 database, R2 bucket etc.) in Cloudflare Workers.
  *
  * @see {@link https://hono.dev/docs/api/context#env}
  *
  * @example
  * ```ts
  * // Environment object for Cloudflare Workers
  * app.get('*', async c => {
  *   const counter = c.env.COUNTER
  * })
  * ```
  */
  env = {};
  #var;
  finalized = false;
  /**
  * `.error` can get the error object from the middleware if the Handler throws an error.
  *
  * @see {@link https://hono.dev/docs/api/context#error}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   await next()
  *   if (c.error) {
  *     // do something...
  *   }
  * })
  * ```
  */
  error;
  #status;
  #executionCtx;
  #res;
  #layout;
  #renderer;
  #notFoundHandler;
  #preparedHeaders;
  #matchResult;
  #path;
  /**
  * Creates an instance of the Context class.
  *
  * @param req - The Request object.
  * @param options - Optional configuration options for the context.
  */
  constructor(req, options) {
    this.#rawRequest = req;
    if (options) {
      this.#executionCtx = options.executionCtx;
      this.env = options.env;
      this.#notFoundHandler = options.notFoundHandler;
      this.#path = options.path;
      this.#matchResult = options.matchResult;
    }
  }
  /**
  * `.req` is the instance of {@link HonoRequest}.
  */
  get req() {
    this.#req ??= new HonoRequest(this.#rawRequest, this.#path, this.#matchResult);
    return this.#req;
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#event}
  * The FetchEvent associated with the current request.
  *
  * @throws Will throw an error if the context does not have a FetchEvent.
  */
  get event() {
    if (this.#executionCtx && "respondWith" in this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no FetchEvent");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#executionctx}
  * The ExecutionContext associated with the current request.
  *
  * @throws Will throw an error if the context does not have an ExecutionContext.
  */
  get executionCtx() {
    if (this.#executionCtx) return this.#executionCtx;
    else throw Error("This context has no ExecutionContext");
  }
  /**
  * @see {@link https://hono.dev/docs/api/context#res}
  * The Response object for the current request.
  */
  get res() {
    return this.#res ||= createResponseInstance(null, { headers: this.#preparedHeaders ??= new Headers() });
  }
  /**
  * Sets the Response object for the current request.
  *
  * @param _res - The Response object to set.
  */
  set res(_res) {
    if (this.#res && _res) {
      _res = createResponseInstance(_res.body, _res);
      for (const [k, v] of this.#res.headers.entries()) {
        if (k === "content-type") continue;
        if (k === "set-cookie") {
          const cookies = this.#res.headers.getSetCookie();
          _res.headers.delete("set-cookie");
          for (const cookie of cookies) _res.headers.append("set-cookie", cookie);
        } else _res.headers.set(k, v);
      }
    }
    this.#res = _res;
    this.finalized = true;
  }
  /**
  * `.render()` can create a response within a layout.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   return c.render('Hello!')
  * })
  * ```
  */
  render = (...args) => {
    this.#renderer ??= (content) => this.html(content);
    return this.#renderer(...args);
  };
  /**
  * Sets the layout for the response.
  *
  * @param layout - The layout to set.
  * @returns The layout function.
  */
  setLayout = (layout2) => this.#layout = layout2;
  /**
  * Gets the current layout for the response.
  *
  * @returns The current layout function.
  */
  getLayout = () => this.#layout;
  /**
  * `.setRenderer()` can set the layout in the custom middleware.
  *
  * @see {@link https://hono.dev/docs/api/context#render-setrenderer}
  *
  * @example
  * ```tsx
  * app.use('*', async (c, next) => {
  *   c.setRenderer((content) => {
  *     return c.html(
  *       <html>
  *         <body>
  *           <p>{content}</p>
  *         </body>
  *       </html>
  *     )
  *   })
  *   await next()
  * })
  * ```
  */
  setRenderer = (renderer) => {
    this.#renderer = renderer;
  };
  /**
  * `.header()` can set headers.
  *
  * @see {@link https://hono.dev/docs/api/context#header}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *
  *   // Append multiple headers using the append option (e.g. Vary)
  *   c.header('Vary', 'Accept-Encoding', { append: true })
  *   c.header('Vary', 'User-Agent', { append: true })
  *
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  header = (name, value, options) => {
    if (this.finalized && !this.#res.bodyUsed) this.#res = createResponseInstance(this.#res.body, this.#res);
    const headers = this.#res ? this.#res.headers : this.#preparedHeaders ??= new Headers();
    if (value === void 0) headers.delete(name);
    else if (options?.append) headers.append(name, value);
    else headers.set(name, value);
  };
  status = (status) => {
    this.#status = status;
  };
  /**
  * `.set()` can set the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.use('*', async (c, next) => {
  *   c.set('message', 'Hono is hot!!')
  *   await next()
  * })
  * ```
  */
  set = (key, value) => {
    this.#var ??= /* @__PURE__ */ new Map();
    this.#var.set(key, value);
  };
  /**
  * `.get()` can use the value specified by the key.
  *
  * @see {@link https://hono.dev/docs/api/context#set-get}
  *
  * @example
  * ```ts
  * app.get('/', (c) => {
  *   const message = c.get('message')
  *   return c.text(`The message is "${message}"`)
  * })
  * ```
  */
  get = (key) => {
    return this.#var ? this.#var.get(key) : void 0;
  };
  /**
  * `.var` can access the value of a variable.
  *
  * @see {@link https://hono.dev/docs/api/context#var}
  *
  * @example
  * ```ts
  * const result = c.var.client.oneMethod()
  * ```
  */
  get var() {
    if (!this.#var) return {};
    return Object.fromEntries(this.#var);
  }
  #newResponse(data, arg, headers) {
    let responseHeaders = this.#res ? new Headers(this.#res.headers) : this.#preparedHeaders;
    if (typeof arg === "object" && arg.headers) {
      responseHeaders ??= new Headers();
      for (const [key, value] of new Headers(arg.headers)) if (key === "set-cookie") responseHeaders.append(key, value);
      else responseHeaders.set(key, value);
    }
    if (headers) {
      if (!responseHeaders) {
        let count = 0;
        for (const k in headers) if (++count > 1 || typeof headers[k] !== "string") {
          responseHeaders = new Headers();
          break;
        }
      }
      if (responseHeaders) for (const k in headers) {
        const v = headers[k];
        if (typeof v === "string") responseHeaders.set(k, v);
        else {
          responseHeaders.delete(k);
          for (const v2 of v) responseHeaders.append(k, v2);
        }
      }
    }
    const status = typeof arg === "number" ? arg : arg?.status ?? this.#status;
    return createResponseInstance(data, {
      status,
      headers: responseHeaders ?? headers
    });
  }
  newResponse = (...args) => this.#newResponse(...args);
  /**
  * `.body()` can return the HTTP response.
  * You can set headers with `.header()` and set HTTP status code with `.status`.
  * This can also be set in `.text()`, `.json()` and so on.
  *
  * @see {@link https://hono.dev/docs/api/context#body}
  *
  * @example
  * ```ts
  * app.get('/welcome', (c) => {
  *   // Set headers
  *   c.header('X-Message', 'Hello!')
  *   c.header('Content-Type', 'text/plain')
  *   // Set HTTP status code
  *   c.status(201)
  *
  *   // Return the response body
  *   return c.body('Thank you for coming')
  * })
  * ```
  */
  body = (data, arg, headers) => this.#newResponse(data, arg, headers);
  /**
  * `.text()` can render text as `Content-Type:text/plain`.
  *
  * @see {@link https://hono.dev/docs/api/context#text}
  *
  * @example
  * ```ts
  * app.get('/say', (c) => {
  *   return c.text('Hello!')
  * })
  * ```
  */
  text = (text, arg, headers) => {
    return !this.#preparedHeaders && !this.#status && !arg && !headers && !this.finalized ? new Response(text) : this.#newResponse(text, arg, setDefaultContentType(TEXT_PLAIN, headers));
  };
  /**
  * `.json()` can render JSON as `Content-Type:application/json`.
  *
  * @see {@link https://hono.dev/docs/api/context#json}
  *
  * @example
  * ```ts
  * app.get('/api', (c) => {
  *   return c.json({ message: 'Hello!' })
  * })
  * ```
  */
  json = (object, arg, headers) => {
    return this.#newResponse(JSON.stringify(object), arg, setDefaultContentType("application/json", headers));
  };
  html = (html, arg, headers) => {
    const res = (html2) => this.#newResponse(html2, arg, setDefaultContentType("text/html; charset=UTF-8", headers));
    return typeof html === "object" ? resolveCallback(html, HtmlEscapedCallbackPhase.Stringify, false, {}).then(res) : res(html);
  };
  /**
  * `.redirect()` can Redirect, default status code is 302.
  *
  * @see {@link https://hono.dev/docs/api/context#redirect}
  *
  * @example
  * ```ts
  * app.get('/redirect', (c) => {
  *   return c.redirect('/')
  * })
  * app.get('/redirect-permanently', (c) => {
  *   return c.redirect('/', 301)
  * })
  * ```
  */
  redirect = (location, status) => {
    const locationString = String(location);
    this.header("Location", !/[^\x00-\xFF]/.test(locationString) ? locationString : encodeURI(locationString));
    return this.newResponse(null, status ?? 302);
  };
  /**
  * `.notFound()` can return the Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/context#notfound}
  *
  * @example
  * ```ts
  * app.get('/notfound', (c) => {
  *   return c.notFound()
  * })
  * ```
  */
  notFound = () => {
    this.#notFoundHandler ??= () => createResponseInstance();
    return this.#notFoundHandler(this);
  };
};

// node_modules/hono/dist/compose.js
var compose = (middleware, onError, onNotFound) => {
  return (context, next) => {
    let index = -1;
    return dispatch(0);
    async function dispatch(i) {
      if (i <= index) throw new Error("next() called multiple times");
      index = i;
      let res;
      let isError = false;
      let handler;
      if (middleware[i]) {
        handler = middleware[i][0][0];
        context.req.routeIndex = i;
      } else handler = i === middleware.length && next || void 0;
      if (handler) try {
        res = await handler(context, () => dispatch(i + 1));
      } catch (err) {
        if (err instanceof Error && onError) {
          context.error = err;
          res = await onError(err, context);
          isError = true;
        } else throw err;
      }
      else if (context.finalized === false && onNotFound) res = await onNotFound(context);
      if (res && (context.finalized === false || isError)) context.res = res;
      return context;
    }
  };
};

// node_modules/hono/dist/helper/route/index.js
var matchedRoutes = (c) => c.req[GET_MATCH_RESULT][0].map(([[, route]]) => route);
var routePath = (c, index) => matchedRoutes(c).at(index ?? c.req.routeIndex)?.path ?? "";

// node_modules/hono/dist/router.js
var METHODS = [
  "get",
  "post",
  "put",
  "delete",
  "options",
  "patch",
  "query"
];
var MESSAGE_MATCHER_IS_ALREADY_BUILT = "Can not add a route since the matcher is already built.";
var UnsupportedPathError = class extends Error {
};

// node_modules/hono/dist/utils/constants.js
var COMPOSED_HANDLER = "__COMPOSED_HANDLER";

// node_modules/hono/dist/utils/mount.js
var countTrailingSlashes = (path) => {
  let index = path.length;
  while (index > 0 && path.charCodeAt(index - 1) === 47) index--;
  return path.length - index;
};
var getPathPrefixLength = (c, pathPrefix, routePath2) => {
  if (!/[:*]/.test(pathPrefix)) return pathPrefix.length;
  const path = c.req.path;
  const matchResult = c.req[GET_MATCH_RESULT];
  const paramNames = /* @__PURE__ */ new Set();
  let length = 0;
  for (const part of splitRoutingPath(pathPrefix)) {
    if (part[0] === ":" && part.endsWith("}?")) throw new Error(`mount(): Optional regular expression parameters are not supported in "${routePath2}".`);
    const pattern = getPattern(part);
    if (pattern && pattern !== "*") {
      const name = pattern[1];
      if (paramNames.has(name)) throw new Error(`mount(): Duplicate path parameter "${name}" in "${routePath2}".`);
      paramNames.add(name);
    }
    if (pattern && pattern !== "*" && pattern[2] !== true) {
      const value = matchResult.length === 2 ? matchResult[1][matchResult[0][c.req.routeIndex][1][pattern[1]]] : matchResult[0][c.req.routeIndex][1][pattern[1]];
      length += value.length + 1;
    } else if (pattern || part.endsWith("*")) {
      const end = path.indexOf("/", length + 1);
      length = end === -1 ? path.length : end;
    } else length += part.length + 1;
  }
  return length;
};
var createMountedRequest = (c, pathPrefix, routePath2) => {
  if (/[^/]\*$/.test(routePath2)) throw new Error(`mount(): Wildcard must follow "/" in "${routePath2}".`);
  const prefixLength = getPathPrefixLength(c, pathPrefix, routePath2);
  const path = c.req.path.slice(prefixLength) || "/";
  if (prefixLength > c.req.path.length || path[0] !== "/" || /\/(?:\.|%2e){1,2}(?:\/|$)/i.test(path)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawUrl = c.req.raw.url;
  if (/^[^/?#]*\/\/[^/?#\\]*[?#\\]/.test(rawUrl)) throw new HTTPException(400, { message: "Invalid mounted path" });
  const rawPathEnd = rawUrl.search(/[?#]/);
  const rawTrailingSlashes = countTrailingSlashes(rawPathEnd === -1 ? rawUrl : rawUrl.slice(0, rawPathEnd));
  if (rawTrailingSlashes > 1 && countTrailingSlashes(c.req.path) === rawTrailingSlashes - 1) throw new HTTPException(400, { message: "Invalid mounted path" });
  const url = new URL(rawUrl);
  url.pathname = path.replace(/[\\\t\n\r]/g, encodeURIComponent);
  if (path.includes("%")) {
  }
  return new Request(url, c.req.raw);
};

// node_modules/hono/dist/hono-base.js
var notFoundHandler = (c) => {
  return c.text("404 Not Found", 404);
};
var errorHandler = (err, c) => {
  if ("getResponse" in err) {
    const res = err.getResponse();
    return c.newResponse(res.body, res);
  }
  console.error(err);
  return c.text("Internal Server Error", 500);
};
var Hono = class Hono2 {
  get;
  post;
  put;
  delete;
  options;
  patch;
  query;
  all;
  on;
  use;
  router;
  getPath;
  _basePath = "/";
  #path = "/";
  routes = [];
  constructor(options = {}) {
    [...METHODS, "all"].forEach((method) => {
      this[method] = (args1, ...args) => {
        const methodName = method.toUpperCase();
        if (typeof args1 === "string") this.#path = args1;
        else this.#addRoute(methodName, this.#path, args1);
        args.forEach((handler) => {
          this.#addRoute(methodName, this.#path, handler);
        });
        return this;
      };
    });
    this.on = (method, path, ...handlers) => {
      for (const p of [path].flat()) {
        this.#path = p;
        for (const m of [method].flat()) {
          const methodName = m.toUpperCase();
          for (const handler of handlers) this.#addRoute(methodName, this.#path, handler);
        }
      }
      return this;
    };
    this.use = (arg1, ...handlers) => {
      if (typeof arg1 === "string") this.#path = arg1;
      else {
        this.#path = "*";
        handlers.unshift(arg1);
      }
      handlers.forEach((handler) => {
        this.#addRoute("ALL", this.#path, handler);
      });
      return this;
    };
    const { strict, ...optionsWithoutStrict } = options;
    Object.assign(this, optionsWithoutStrict);
    this.getPath = strict ?? true ? options.getPath ?? getPath : getPathNoStrict;
  }
  #clone() {
    const clone = new Hono2({
      router: this.router,
      getPath: this.getPath
    });
    clone.errorHandler = this.errorHandler;
    clone.#notFoundHandler = this.#notFoundHandler;
    clone.routes = this.routes;
    return clone;
  }
  #notFoundHandler = notFoundHandler;
  errorHandler = errorHandler;
  /**
  * `.route()` allows grouping other Hono instance in routes.
  *
  * @see {@link https://hono.dev/docs/api/routing#grouping}
  *
  * @param {string} path - base Path
  * @param {Hono} app - other Hono instance
  * @returns {Hono} routed Hono instance
  *
  * @example
  * ```ts
  * const app = new Hono()
  * const app2 = new Hono()
  *
  * app2.get("/user", (c) => c.text("user"))
  * app.route("/api", app2) // GET /api/user
  * ```
  */
  route(path, app2) {
    const subApp = this.basePath(path);
    app2.routes.map((r) => {
      let handler;
      if (app2.errorHandler === errorHandler) handler = r.handler;
      else {
        handler = async (c, next) => (await compose([], app2.errorHandler)(c, () => r.handler(c, next))).res;
        handler[COMPOSED_HANDLER] = r.handler;
      }
      subApp.#addRoute(r.method, r.path, handler, r.basePath);
    });
    return this;
  }
  /**
  * `.basePath()` allows base paths to be specified.
  *
  * @see {@link https://hono.dev/docs/api/routing#base-path}
  *
  * @param {string} path - base Path
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * const api = new Hono().basePath('/api')
  * ```
  */
  basePath(path) {
    const subApp = this.#clone();
    subApp._basePath = mergePath(this._basePath, path);
    return subApp;
  }
  /**
  * `.onError()` handles an error and returns a customized Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#error-handling}
  *
  * @param {ErrorHandler} handler - request Handler for error
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.onError((err, c) => {
  *   console.error(`${err}`)
  *   return c.text('Custom Error Message', 500)
  * })
  * ```
  */
  onError = (handler) => {
    this.errorHandler = handler;
    return this;
  };
  /**
  * `.notFound()` allows you to customize a Not Found Response.
  *
  * @see {@link https://hono.dev/docs/api/hono#not-found}
  *
  * @param {NotFoundHandler} handler - request handler for not-found
  * @returns {Hono} changed Hono instance
  *
  * @example
  * ```ts
  * app.notFound((c) => {
  *   return c.text('Custom 404 Message', 404)
  * })
  * ```
  */
  notFound = (handler) => {
    this.#notFoundHandler = handler;
    return this;
  };
  /**
  * `.mount()` allows you to mount applications built with other frameworks into your Hono application.
  *
  * @deprecated Use `mount()` from `hono/mount` instead. `.mount()` will be removed in v5.
  *
  * @see {@link https://hono.dev/docs/api/hono#mount}
  *
  * @param {string} path - base Path
  * @param {Function} applicationHandler - other Request Handler
  * @param {MountOptions} [options] - options of `.mount()`
  * @returns {Hono} mounted Hono instance
  * @throws {Error} If automatic request rewriting encounters duplicate path parameter names or an optional regular expression parameter.
  * @throws {HTTPException} With status 400 if automatic request rewriting cannot safely preserve the routed path.
  *
  * @example
  * ```ts
  * import { Router as IttyRouter } from 'itty-router'
  * import { Hono } from 'hono'
  * // Create itty-router application
  * const ittyRouter = IttyRouter()
  * // GET /itty-router/hello
  * ittyRouter.get('/hello', () => new Response('Hello from itty-router'))
  *
  * const app = new Hono()
  * app.mount('/itty-router', ittyRouter.handle)
  * ```
  *
  * @example
  * ```ts
  * const app = new Hono()
  * // Send the request to another application without modification.
  * app.mount('/app', anotherApp, {
  *   replaceRequest: (req) => req,
  * })
  * ```
  */
  mount(path, applicationHandler, options) {
    let replaceRequest;
    let optionHandler;
    if (options) {
      if (typeof options === "function") optionHandler = options;
      else {
        optionHandler = options.optionHandler;
        if (options.replaceRequest === false) replaceRequest = (request) => request;
        else replaceRequest = options.replaceRequest;
      }
    }
    const getOptions = optionHandler ? (c) => {
      const options2 = optionHandler(c);
      return Array.isArray(options2) ? options2 : [options2];
    } : (c) => {
      let executionContext = void 0;
      try {
        executionContext = c.executionCtx;
      } catch {
      }
      return [c.env, executionContext];
    };
    const defaultReplaceRequest = (c) => {
      const mountedRoutePath = routePath(c);
      return createMountedRequest(c, mountedRoutePath.replace(/\/?\*$/, ""), mountedRoutePath);
    };
    const handler = async (c, next) => {
      const res = await applicationHandler(replaceRequest ? replaceRequest(c.req.raw) : defaultReplaceRequest(c), ...getOptions(c));
      if (res) return res;
      await next();
    };
    this.#addRoute("ALL", mergePath(path, "*"), handler);
    return this;
  }
  #addRoute(method, path, handler, baseRoutePath) {
    path = mergePath(this._basePath, path);
    const r = {
      basePath: baseRoutePath !== void 0 ? mergePath(this._basePath, baseRoutePath) : this._basePath,
      path,
      method,
      handler
    };
    this.router.add(method, path, [handler, r]);
    this.routes.push(r);
  }
  #handleError(err, c) {
    if (err instanceof Error) return this.errorHandler(err, c);
    throw err;
  }
  #dispatch(request, executionCtx, env, method) {
    if (method === "HEAD") return (async () => new Response(null, await this.#dispatch(request, executionCtx, env, "GET")))();
    const path = this.getPath(request, { env });
    const matchResult = this.router.match(method, path);
    const c = new Context(request, {
      path,
      matchResult,
      env,
      executionCtx,
      notFoundHandler: this.#notFoundHandler
    });
    if (matchResult[0].length === 1) {
      let res;
      try {
        res = matchResult[0][0][0][0](c, async () => {
          c.res = await this.#notFoundHandler(c);
        });
      } catch (err) {
        return this.#handleError(err, c);
      }
      return res instanceof Promise ? res.then((resolved) => resolved || (c.finalized ? c.res : this.#notFoundHandler(c))).catch((err) => this.#handleError(err, c)) : res ?? this.#notFoundHandler(c);
    }
    const composed = compose(matchResult[0], this.errorHandler, this.#notFoundHandler);
    return (async () => {
      try {
        const context = await composed(c);
        if (!context.finalized) throw new Error("Context is not finalized. Did you forget to return a Response object or `await next()`?");
        return context.res;
      } catch (err) {
        return this.#handleError(err, c);
      }
    })();
  }
  /**
  * `.fetch()` will be entry point of your app.
  *
  * @see {@link https://hono.dev/docs/api/hono#fetch}
  *
  * @param {Request} request - request Object of request
  * @param {Env} env - env Object
  * @param {ExecutionContext} executionCtx - context of execution
  * @returns {Response | Promise<Response>} response of request
  *
  */
  fetch = (request, ...rest) => {
    return this.#dispatch(request, rest[1], rest[0], request.method);
  };
  /**
  * `.request()` is a useful method for testing.
  * You can pass a URL or pathname to send a GET request.
  * app will return a Response object.
  * ```ts
  * test('GET /hello is ok', async () => {
  *   const res = await app.request('/hello')
  *   expect(res.status).toBe(200)
  * })
  * ```
  * @see https://hono.dev/docs/api/hono#request
  */
  request = (input, requestInit, Env, executionCtx) => {
    if (input instanceof Request) return this.fetch(requestInit ? new Request(input, requestInit) : input, Env, executionCtx);
    input = input.toString();
    return this.fetch(new Request(/^https?:\/\//.test(input) ? input : `http://localhost${mergePath("/", input)}`, requestInit), Env, executionCtx);
  };
  /**
  * `.fire()` automatically adds a global fetch event listener.
  * This can be useful for environments that adhere to the Service Worker API, such as non-ES module Cloudflare Workers.
  * @deprecated
  * Use `fire` from `hono/service-worker` instead.
  * ```ts
  * import { Hono } from 'hono'
  * import { fire } from 'hono/service-worker'
  *
  * const app = new Hono()
  * // ...
  * fire(app)
  * ```
  * @see https://hono.dev/docs/api/hono#fire
  * @see https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API
  * @see https://developers.cloudflare.com/workers/reference/migrate-to-module-workers/
  */
  fire = () => {
    addEventListener("fetch", (event) => {
      event.respondWith(this.#dispatch(event.request, event, void 0, event.request.method));
    });
  };
};

// node_modules/hono/dist/router/utils.js
var createNullObject = () => /* @__PURE__ */ Object.create(null);

// node_modules/hono/dist/router/reg-exp-router/matcher.js
var emptyParam = [];
function match(method, path) {
  const matchers = this.buildAllMatchers();
  const match2 = ((method2, path2) => {
    const matcher = matchers[method2] || matchers["ALL"];
    const staticMatch = matcher[2][path2];
    if (staticMatch) return staticMatch;
    const match3 = path2.match(matcher[0]);
    if (!match3) return [[], emptyParam];
    const index = match3.indexOf("", 1);
    return [matcher[1][index], match3];
  });
  this.match = match2;
  return match2(method, path);
}

// node_modules/hono/dist/router/reg-exp-router/node.js
var LABEL_REG_EXP_STR = "[^/]+";
var ONLY_WILDCARD_REG_EXP_STR = "[^]*";
var TAIL_WILDCARD_REG_EXP_STR = "(?:|/[^]*)";
var PATH_ERROR = Symbol();
var regExpMetaChars = /* @__PURE__ */ new Set(".\\+*[^]$()");
function compareKey(a, b) {
  if (a.length === 1) return b.length === 1 ? a < b ? -1 : 1 : -1;
  if (b.length === 1) return 1;
  if (a === "[^]*" || a === "(?:|/[^]*)") return b === "[^]*" ? -1 : 1;
  else if (b === "[^]*" || b === "(?:|/[^]*)") return -1;
  if (a === "[^/]+") return 1;
  else if (b === "[^/]+") return -1;
  return a.length === b.length ? a < b ? -1 : 1 : b.length - a.length;
}
var Node = class Node2 {
  #index;
  #varIndex;
  #children = createNullObject();
  insert(tokens, index, paramMap, context, keys) {
    let node = this;
    for (let i = 0, len = tokens.length; i < len; i++) {
      const token = tokens[i];
      const pattern = token.length === 1 ? token === "*" ? i === len - 1 ? [
        "",
        "",
        ONLY_WILDCARD_REG_EXP_STR
      ] : [
        "",
        "",
        LABEL_REG_EXP_STR
      ] : null : token === "/*" ? [
        "",
        "",
        TAIL_WILDCARD_REG_EXP_STR
      ] : token.match(/^\:([^\{\}]+)(?:\{(.+)\})?$/);
      let nextNode;
      if (pattern) {
        const name = pattern[1];
        let regexpStr = pattern[2] || "[^/]+";
        if (name && pattern[2]) {
          if (new RegExp(regexpStr).test("")) throw PATH_ERROR;
          regexpStr = regexpStr.replace(/^\((?!\?:)(?=[^)]+\)$)/, "(?:");
          if (/\((?!\?:)/.test(regexpStr)) throw PATH_ERROR;
          if (regexpStr.length === 1 && regExpMetaChars.has(regexpStr)) throw PATH_ERROR;
        }
        keys.push(regexpStr);
        nextNode = node.#children[regexpStr];
        if (!nextNode) {
          if (regexpStr !== "[^]*" && regexpStr !== "(?:|/[^]*)") {
            for (const k in node.#children) if ((regexpStr.length > 1 || k.length > 1) && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          }
          nextNode = node.#children[regexpStr] = new Node2();
        }
        if (name !== "") {
          nextNode.#varIndex ??= context.varIndex++;
          paramMap.push([name, nextNode.#varIndex]);
        }
      } else {
        keys.push(token);
        nextNode = node.#children[token];
        if (!nextNode) {
          for (const k in node.#children) if (k.length > 1 && k !== "[^]*" && k !== "(?:|/[^]*)") throw PATH_ERROR;
          nextNode = node.#children[token] = new Node2();
        }
      }
      node = nextNode;
    }
    if (node.#index !== void 0) throw PATH_ERROR;
    node.#index = index;
  }
  buildRegExpStr() {
    const strList = Object.keys(this.#children).sort(compareKey).map((k) => {
      const c = this.#children[k];
      const childStr = c.buildRegExpStr();
      return childStr === "" ? "" : (typeof c.#varIndex === "number" ? `(${k})@${c.#varIndex}` : regExpMetaChars.has(k) ? `\\${k}` : k) + childStr;
    }).filter(Boolean);
    if (typeof this.#index === "number" && this.#index !== -1) strList.unshift(`#${this.#index}`);
    if (strList.length === 0) return "";
    if (strList.length === 1) return strList[0];
    return "(?:" + strList.join("|") + ")";
  }
};

// node_modules/hono/dist/router/reg-exp-router/trie.js
var Trie = class {
  #context = { varIndex: 0 };
  #root = new Node();
  #index = 0;
  paths = createNullObject();
  insert(path, isStatic) {
    const keys = [];
    if (isStatic) {
      this.#root.insert(path.split(""), -1, [], this.#context, keys);
      this.paths[path] = [
        -1,
        [],
        keys
      ];
      return;
    }
    const paramAssoc = [];
    const groups = [];
    let markedPath = path;
    for (let i = 0; ; ) {
      let replaced = false;
      markedPath = markedPath.replace(/\{(?:\{[\d,]+\}|[^}])+\}/g, (m) => {
        const mark = `@\\${i}`;
        groups[i] = [mark, m];
        i++;
        replaced = true;
        return mark;
      });
      if (!replaced) break;
    }
    const tokens = markedPath.match(/(?::[^\/]+)|(?:\/\*$)|./gs) || [];
    for (let i = groups.length - 1; i >= 0; i--) {
      const [mark] = groups[i];
      for (let j = tokens.length - 1; j >= 0; j--) if (tokens[j].indexOf(mark) !== -1) {
        tokens[j] = tokens[j].replace(mark, groups[i][1]);
        break;
      }
    }
    this.#root.insert(tokens, this.#index, paramAssoc, this.#context, keys);
    this.paths[path] = [
      this.#index++,
      paramAssoc,
      keys
    ];
  }
  buildRegExp() {
    let regexp = this.#root.buildRegExpStr();
    if (regexp === "") return [
      /^$/,
      [],
      []
    ];
    let captureIndex = 0;
    const indexReplacementMap = [];
    const paramReplacementMap = [];
    regexp = regexp.replace(/#(\d+)|@(\d+)|\.\*\$/g, (_, handlerIndex, paramIndex) => {
      if (handlerIndex !== void 0) {
        indexReplacementMap[++captureIndex] = Number(handlerIndex);
        return "$()";
      }
      if (paramIndex !== void 0) {
        paramReplacementMap[Number(paramIndex)] = ++captureIndex;
        return "";
      }
      return "";
    });
    return [
      new RegExp(`^${regexp}`),
      indexReplacementMap,
      paramReplacementMap
    ];
  }
};

// node_modules/hono/dist/router/reg-exp-router/router.js
function endsWithWildcard(keys) {
  const tail = keys[keys.length - 1];
  return tail === "[^]*" || tail === "(?:|/[^]*)";
}
function covers(wildcard, target) {
  const last = wildcard.length - 1;
  for (let i = 0; i < last; i++) if (wildcard[i] !== target[i]) return false;
  return wildcard[last] === "[^]*" || target.length === last || target[last] === "/";
}
var RegExpRouter = class {
  name = "RegExpRouter";
  #handlers;
  #tries;
  constructor() {
    this.#handlers = { ["ALL"]: [] };
    this.#tries = { ["ALL"]: new Trie() };
  }
  #insertPath(method, path) {
    try {
      this.#tries[method].insert(path, !/\*|\/:/.test(path));
    } catch (e) {
      throw e === PATH_ERROR ? new UnsupportedPathError(path) : e;
    }
  }
  add(method, path, handler) {
    const handlers = this.#handlers;
    if (!handlers) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    const tries = this.#tries;
    if (!handlers[method]) {
      tries[method] = new Trie();
      handlers[method] = [...handlers["ALL"]];
      for (const p in tries["ALL"].paths) this.#insertPath(method, p);
    }
    if (path === "/*") path = "*";
    const methods = method === "ALL" ? Object.keys(handlers) : [method];
    const paths = checkOptionalParameter(path) || [path];
    for (const path2 of paths) for (const m of methods) {
      if (!tries[m].paths[path2]) this.#insertPath(m, path2);
      handlers[m].push([handler, path2]);
    }
  }
  match = match;
  buildAllMatchers() {
    const matchers = createNullObject();
    for (const method of Object.keys(this.#handlers)) matchers[method] = this.#buildMatcher(method);
    this.#handlers = this.#tries = void 0;
    return matchers;
  }
  #buildMatcher(method) {
    const handlers = this.#handlers[method];
    const trie = this.#tries[method];
    const staticMap = createNullObject();
    const handlerData = [];
    const [regexp, indexReplacementMap, paramReplacementMap] = trie.buildRegExp();
    const own = createNullObject();
    const entries = handlers.map(([h, p], i) => {
      (own[p] ??= []).push(i);
      return [h, trie.paths[p][1].reduceRight((map, [key, varIndex]) => {
        map[key] = paramReplacementMap[varIndex];
        return map;
      }, createNullObject())];
    });
    const wildcards = Object.keys(own).filter((p) => endsWithWildcard(trie.paths[p][2]));
    for (const path in trie.paths) {
      const [index, , keys] = trie.paths[path];
      const indexes = [...own[path]];
      for (const p of wildcards) if (p !== path && covers(trie.paths[p][2], keys)) indexes.push(...own[p]);
      const data = indexes.sort((a, b) => a - b).map((i) => entries[i]);
      if (index === -1) {
        const last = Math.max(-1, ...data.flatMap(([, map]) => Object.values(map)));
        staticMap[path] = [data, last === -1 ? emptyParam : path.match(regexp).slice(0, last + 1)];
      } else handlerData[index] = data;
    }
    return [
      regexp,
      indexReplacementMap.map((i) => handlerData[i]),
      staticMap
    ];
  }
};

// node_modules/hono/dist/router/smart-router/router.js
var SmartRouter = class {
  name = "SmartRouter";
  #routers = [];
  #routes = [];
  constructor(init) {
    this.#routers = init.routers;
  }
  add(method, path, handler) {
    if (!this.#routes) throw new Error(MESSAGE_MATCHER_IS_ALREADY_BUILT);
    this.#routes.push([
      method,
      path,
      handler
    ]);
  }
  match(method, path) {
    if (!this.#routes) throw new Error("Fatal error");
    const routers = this.#routers;
    const routes = this.#routes;
    const len = routers.length;
    let i = 0;
    let res;
    for (; i < len; i++) {
      const router = routers[i];
      try {
        for (let i2 = 0, len2 = routes.length; i2 < len2; i2++) router.add(...routes[i2]);
        res = router.match(method, path);
      } catch (e) {
        if (e instanceof UnsupportedPathError) continue;
        throw e;
      }
      this.match = router.match.bind(router);
      this.#routers = [router];
      this.#routes = void 0;
      break;
    }
    if (i === len) throw new Error("Fatal error");
    this.name = `SmartRouter + ${this.activeRouter.name}`;
    return res;
  }
  get activeRouter() {
    if (this.#routes || this.#routers.length !== 1) throw new Error("No active router has been determined yet.");
    return this.#routers[0];
  }
};

// node_modules/hono/dist/router/trie-router/node.js
var emptyParams = createNullObject();
var order = 0;
var Node3 = class Node4 {
  #methods = [];
  #children = createNullObject();
  #patterns = [];
  #pattern;
  #params = emptyParams;
  insert(method, path, handler) {
    let curNode = this;
    const parts = splitRoutingPath(path);
    const possibleKeys = /* @__PURE__ */ new Set();
    let i = 0;
    for (const p of parts) {
      const nextP = parts[++i];
      const pattern = getPattern(p, nextP) || (nextP === void 0 && p && p.indexOf("*") === p.length - 1 ? p : null);
      const isParam = Array.isArray(pattern);
      const key = isParam ? pattern[0] : pattern || p;
      const child = curNode.#children[key] ||= new Node4();
      if (pattern && !child.#pattern) {
        child.#pattern = pattern;
        curNode.#patterns.push(child);
      }
      curNode = child;
      if (isParam) possibleKeys.add(pattern[1]);
    }
    curNode.#methods.push({ [method]: {
      handler,
      possibleKeys: [...possibleKeys],
      score: ++order
    } });
  }
  #pushHandlerSets(handlerSets, node, method, nodeParams, params) {
    for (let i = 0, len = node.#methods.length; i < len; i++) {
      const m = node.#methods[i];
      const handlerSet = m[method] || m["ALL"];
      if (handlerSet) {
        handlerSet.params = createNullObject();
        handlerSets.push(handlerSet);
        for (let i2 = 0, len2 = handlerSet.possibleKeys.length; i2 < len2; i2++) {
          const key = handlerSet.possibleKeys[i2];
          handlerSet.params[key] = params?.[key] && !i2 ? params[key] : nodeParams[key] ?? params?.[key];
        }
      }
    }
  }
  search(method, path) {
    const handlerSets = [];
    this.#params = emptyParams;
    let curNodes = [this];
    const parts = splitPath(path);
    const curNodesQueue = [];
    const len = parts.length;
    let partOffsets = null;
    for (let i = 0; i < len; i++) {
      const part = parts[i];
      const isLast = i === len - 1;
      const tempNodes = [];
      for (let j = 0, len2 = curNodes.length; j < len2; j++) {
        const node = curNodes[j];
        const nextNode = node.#children[part];
        if (nextNode) {
          nextNode.#params = node.#params;
          if (isLast) {
            if (nextNode.#children["*"]) this.#pushHandlerSets(handlerSets, nextNode.#children["*"], method, node.#params);
            this.#pushHandlerSets(handlerSets, nextNode, method, node.#params);
          } else tempNodes.push(nextNode);
        }
        for (const child of node.#patterns) {
          const pattern = child.#pattern;
          const params = node.#params === emptyParams ? {} : { ...node.#params };
          if (typeof pattern === "string") {
            if (pattern === "*" || part.startsWith(pattern.slice(0, -1))) {
              this.#pushHandlerSets(handlerSets, child, method, node.#params);
              if (pattern === "*") {
                child.#params = params;
                tempNodes.push(child);
              }
            }
            continue;
          }
          const [, name, matcher] = pattern;
          if (!part && matcher === true) continue;
          if (matcher !== true) {
            if (!partOffsets) {
              partOffsets = [];
              let offset = path[0] === "/" ? 1 : 0;
              for (let p = 0; p < len; p++) {
                partOffsets[p] = offset;
                offset += parts[p].length + 1;
              }
            }
            const restPathString = path.slice(partOffsets[i]);
            const m = matcher.exec(restPathString);
            if (m) {
              if (!Object.hasOwn(params, name)) params[name] = m[0];
              this.#pushHandlerSets(handlerSets, child, method, node.#params, params);
              if (m[0].length === restPathString.length && child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, node.#params, params);
              for (const _ in child.#children) {
                child.#params = params;
                const componentCount = m[0].match(/\//g)?.length ?? 0;
                (curNodesQueue[componentCount] ||= []).push(child);
                break;
              }
              continue;
            }
          }
          if (matcher === true || matcher.test(part)) {
            if (!Object.hasOwn(params, name)) params[name] = part;
            if (isLast) {
              this.#pushHandlerSets(handlerSets, child, method, params, node.#params);
              if (child.#children["*"]) this.#pushHandlerSets(handlerSets, child.#children["*"], method, params, node.#params);
            } else {
              child.#params = params;
              tempNodes.push(child);
            }
          }
        }
      }
      const shifted = curNodesQueue.shift();
      curNodes = shifted ? tempNodes.concat(shifted) : tempNodes;
    }
    if (handlerSets[1]) handlerSets.sort((a, b) => {
      return a.score - b.score;
    });
    return [handlerSets.map(({ handler, params }) => [handler, params])];
  }
};

// node_modules/hono/dist/router/trie-router/router.js
var TrieRouter = class {
  name = "TrieRouter";
  #node = new Node3();
  add(method, path, handler) {
    for (const result of checkOptionalParameter(path) || [path]) this.#node.insert(method, result, handler);
  }
  match(method, path) {
    return this.#node.search(method, path);
  }
};

// node_modules/hono/dist/hono.js
var Hono3 = class extends Hono {
  /**
  * Creates an instance of the Hono class.
  *
  * @param options - Optional configuration options for the Hono instance.
  */
  constructor(options = {}) {
    super(options);
    this.router = options.router ?? new SmartRouter({ routers: [new RegExpRouter(), new TrieRouter()] });
  }
};

// node_modules/hono/dist/utils/cookie.js
var validCookieNameRegEx = /^[\w!#$%&'*.^`|~+-]+$/;
var relaxedCookieNameRegEx = /^[!#-:<>-[\]-~]+$/;
var validCookieValueRegEx = /^[ !#-:<-[\]-~]*$/;
var trimCookieWhitespace = (value) => {
  let start = 0;
  let end = value.length;
  while (start < end) {
    const charCode = value.charCodeAt(start);
    if (charCode !== 32 && charCode !== 9) break;
    start++;
  }
  while (end > start) {
    const charCode = value.charCodeAt(end - 1);
    if (charCode !== 32 && charCode !== 9) break;
    end--;
  }
  return start === 0 && end === value.length ? value : value.slice(start, end);
};
var parse = (cookie, name) => {
  if (name && cookie.indexOf(name) === -1) return {};
  const pairs = cookie.split(";");
  const parsedCookie = /* @__PURE__ */ Object.create(null);
  for (const pairStr of pairs) {
    const valueStartPos = pairStr.indexOf("=");
    if (valueStartPos === -1) continue;
    const cookieName = trimCookieWhitespace(pairStr.substring(0, valueStartPos));
    if (name && name !== cookieName || !relaxedCookieNameRegEx.test(cookieName) || cookieName in parsedCookie) continue;
    let cookieValue = trimCookieWhitespace(pairStr.substring(valueStartPos + 1));
    if (cookieValue.length >= 2 && cookieValue.startsWith('"') && cookieValue.endsWith('"')) cookieValue = cookieValue.slice(1, -1);
    if (validCookieValueRegEx.test(cookieValue)) {
      parsedCookie[cookieName] = tryDecodeURIComponent(cookieValue);
      if (name) break;
    }
  }
  return parsedCookie;
};
var _serialize = (name, value, opt = {}) => {
  if (!validCookieNameRegEx.test(name)) throw new Error("Invalid cookie name");
  let cookie = `${name}=${value}`;
  if (/^__secure-/i.test(name) && !opt.secure) throw new Error("__Secure- Cookie must have Secure attributes");
  if (/^__host-/i.test(name)) {
    if (!opt.secure) throw new Error("__Host- Cookie must have Secure attributes");
    if (opt.path !== "/") throw new Error('__Host- Cookie must have Path attributes with "/"');
    if (opt.domain) throw new Error("__Host- Cookie must not have Domain attributes");
  }
  for (const key of [
    "domain",
    "path",
    "sameSite",
    "priority"
  ]) if (opt[key] && /[;\r\n]/.test(opt[key])) throw new Error(`${key} must not contain ";", "\\r", or "\\n"`);
  if (opt && typeof opt.maxAge === "number" && opt.maxAge >= 0) {
    if (opt.maxAge > 3456e4) throw new Error("Cookies Max-Age SHOULD NOT be greater than 400 days (34560000 seconds) in duration.");
    cookie += `; Max-Age=${opt.maxAge | 0}`;
  }
  if (opt.domain && opt.prefix !== "host") cookie += `; Domain=${opt.domain}`;
  if (opt.path) cookie += `; Path=${opt.path}`;
  if (opt.expires) {
    if (opt.expires.getTime() - Date.now() > 3456e7) throw new Error("Cookies Expires SHOULD NOT be greater than 400 days (34560000 seconds) in the future.");
    cookie += `; Expires=${opt.expires.toUTCString()}`;
  }
  if (opt.httpOnly) cookie += "; HttpOnly";
  if (opt.secure) cookie += "; Secure";
  if (opt.sameSite) cookie += `; SameSite=${opt.sameSite.charAt(0).toUpperCase() + opt.sameSite.slice(1)}`;
  if (opt.priority) cookie += `; Priority=${opt.priority.charAt(0).toUpperCase() + opt.priority.slice(1)}`;
  if (opt.partitioned) {
    if (!opt.secure) throw new Error("Partitioned Cookie must have Secure attributes");
    cookie += "; Partitioned";
  }
  return cookie;
};
var serialize = (name, value, opt) => {
  value = encodeURIComponent(value);
  return _serialize(name, value, opt);
};

// node_modules/hono/dist/helper/cookie/index.js
var getCookie = (c, key, prefix) => {
  const cookie = c.req.raw.headers.get("Cookie");
  if (typeof key === "string") {
    if (!cookie) return;
    let finalKey = key;
    if (prefix === "secure") finalKey = "__Secure-" + key;
    else if (prefix === "host") finalKey = "__Host-" + key;
    return parse(cookie, finalKey)[finalKey];
  }
  if (!cookie) return {};
  return parse(cookie);
};
var generateCookie = (name, value, opt) => {
  let cookie;
  if (opt?.prefix === "secure") cookie = serialize("__Secure-" + name, value, {
    path: "/",
    ...opt,
    secure: true
  });
  else if (opt?.prefix === "host") cookie = serialize("__Host-" + name, value, {
    ...opt,
    path: "/",
    secure: true,
    domain: void 0
  });
  else cookie = serialize(name, value, {
    path: "/",
    ...opt
  });
  return cookie;
};
var setCookie = (c, name, value, opt) => {
  const cookie = generateCookie(name, value, opt);
  c.header("Set-Cookie", cookie, { append: true });
};
var deleteCookie = (c, name, opt) => {
  const deletedCookie = getCookie(c, name, opt?.prefix);
  setCookie(c, name, "", {
    ...opt,
    maxAge: 0
  });
  return deletedCookie;
};

// src/seed.js
var SEED = [
  // Users (demo logins; password hashes are SHA-256 of the demo passwords)
  `DELETE FROM sessions`,
  `DELETE FROM users`,
  `DELETE FROM team`,
  `DELETE FROM packages`,
  `DELETE FROM addons`,
  `DELETE FROM events`,
  `DELETE FROM shoots`,
  `DELETE FROM editing_jobs`,
  `DELETE FROM albums`,
  `DELETE FROM proofs`,
  `DELETE FROM deliveries`,
  `DELETE FROM costs`,
  `DELETE FROM expenses`,
  `DELETE FROM attendance`,
  `DELETE FROM idempotency_keys`,
  `DELETE FROM calendar_tokens`,
  `DELETE FROM settings`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (1, 'owner', '89d655d5df599d38938a9f60a3b358bc1d2f403f75aaab64b3931f37961361d1', 'owner', 'Studio Owner', NULL)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (2, 'editor', '84f3ee8f646c896e01ed7933bed50414ae8c8000e44880fa0e0d530e71f3b46e', 'editor', 'Ayesha Khan', 1)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (3, 'photographer', 'd02089f30e156062476360cf3b750017e9d7c3a25e886bf765e5a4be7feba27c', 'photographer', 'Usman Ali', 4)`,
  `INSERT INTO users (id, username, password_hash, role, display_name, team_member_id) VALUES (4, 'manager', '866485796cfa8d7c0cf7111640205b83076433547577511d81f8030ae99ecea5', 'manager', 'Studio Manager', NULL)`,
  // Team: 3 editors, 2 photographers, 1 videographer
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (1, 'Ayesha Khan', '0301-1112233', 'editor', 5000, 'Colour grading, album design')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (2, 'Bilal Ahmed', '0301-2223344', 'editor', 4500, 'Retouching, fast turnaround')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (3, 'Sana Malik', '0301-3334455', 'editor', 4500, 'Album design, proofing')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (4, 'Usman Ali', '0301-4445566', 'photographer', 12000, 'Baraat, Walima, drone')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (5, 'Hassan Raza', '0301-5556677', 'photographer', 10000, 'Mehndi, Walima, portraits')`,
  `INSERT INTO team (id, name, phone, role, day_rate, skills) VALUES (6, 'Omar Farooq', '0301-6667788', 'videographer', 9000, 'Cinematic teaser, highlight film')`,
  // Packages & add-ons
  `INSERT INTO packages (id, name, price, days, description) VALUES (1, 'Silver', 35000, 1, 'One day, one photographer, 300+ edited photos')`,
  `INSERT INTO packages (id, name, price, days, description) VALUES (2, 'Gold', 60000, 1, 'One day, photographer + videographer, 500+ edited photos, teaser')`,
  `INSERT INTO packages (id, name, price, days, description) VALUES (3, 'Signature', 185000, 3, 'Three days, full team, drone, cinematic film, premium album')`,
  `INSERT INTO addons (id, name, price) VALUES (1, 'Drone coverage', 15000)`,
  `INSERT INTO addons (id, name, price) VALUES (2, 'Pre-wedding shoot', 25000)`,
  `INSERT INTO addons (id, name, price) VALUES (3, 'Extra hours (2 hrs)', 10000)`,
  `INSERT INTO addons (id, name, price) VALUES (4, 'Extra album pages (16)', 8000)`,
  `INSERT INTO addons (id, name, price) VALUES (5, 'Parent album', 20000)`,
  // Events (9): id, couple, phone, type, date, package, pkg price, addons, addons note, total, advance, balance, balance_due, status, photographer, videographer, venue
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (1, 'Hassan and Zainab', '0321-1000001', 'Baraat', '2026-11-20', 3, 185000, 15000, 'Drone coverage', 200000, 105000, 95000, 1, 'Editing', 4, 6, 'Pearl Continental, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (2, 'Bilal and Ayesha', '0321-1000002', 'Mehndi', '2026-11-14', 2, 60000, 15000, 'Drone coverage', 75000, 75000, 0, 0, 'Settled', 4, 6, 'Bilal residence, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (3, 'Ahmed and Fatima', '0321-1000003', 'Baraat', '2026-11-15', 2, 60000, 10000, 'Extra hours (2 hrs)', 70000, 50000, 20000, 1, 'Editing', 4, NULL, 'Royal Palm Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (4, 'Ali Raza and Sana', '0321-1000004', 'Walima', '2026-11-22', 2, 60000, 10000, 'Extra album pages (16) Rs 8,000 + revision charge Rs 2,000', 70000, 45000, 25000, 1, 'Proofing', 5, 6, 'Chenab Club, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (5, 'Daniyal and Hira', '0321-1000005', 'Mehndi', '2026-12-03', 1, 35000, 0, '', 35000, 35000, 0, 0, 'Settled', 4, NULL, 'Hira residence, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (6, 'Kamran and Iqra', '0321-1000006', 'Baraat', '2026-12-06', 2, 60000, 15000, 'Drone coverage', 75000, 75000, 0, 0, 'Editing', 5, NULL, 'Noor Mahal Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (7, 'Faisal and Maryam', '0321-1000007', 'Walima', '2026-11-28', 2, 60000, 15000, 'Drone coverage', 75000, 45000, 30000, 0, 'Booked', 4, 6, 'The Grand Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (8, 'Hamza and Nida', '0321-1000008', 'Baraat', '2026-11-28', 2, 60000, 0, '', 60000, 30000, 30000, 0, 'Booked', 5, NULL, 'City Palace Marquee, Bahawalpur')`,
  `INSERT INTO events (id, couple, phone, event_type, event_date, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue) VALUES (9, 'Zain and Amna', '0321-1000009', 'Baraat', '2026-12-05', 3, 185000, 80000, 'Drone 15,000 + Pre-wedding 25,000 + Parent album 20,000 + Extra hours 10,000 + Extra pages 10,000', 265000, 265000, 0, 0, 'Proofing', 5, 6, 'Serena Hotel, Bahawalpur')`,
  // Demo CNICs (13 digits, fictional) + event times (v3: CNIC collected at booking)
  `UPDATE events SET cnic = '3520212345671', event_time = '18:00' WHERE id = 1`,
  `UPDATE events SET cnic = '3520223456782', event_time = '17:00' WHERE id = 2`,
  `UPDATE events SET cnic = '3520234567893', event_time = '18:00' WHERE id = 3`,
  `UPDATE events SET cnic = '3520245678904', event_time = '18:00' WHERE id = 4`,
  `UPDATE events SET cnic = '3520256789015', event_time = '17:00' WHERE id = 5`,
  `UPDATE events SET cnic = '3520267890126', event_time = '18:00' WHERE id = 6`,
  `UPDATE events SET cnic = '3520278901237', event_time = '18:00' WHERE id = 7`,
  `UPDATE events SET cnic = '3520289012348', event_time = '18:00' WHERE id = 8`,
  `UPDATE events SET cnic = '3520290123459', event_time = '18:00' WHERE id = 9`,
  // Shoots (Usman Ali = 6 shoot days; Hassan Raza = 6; 28 Nov clash resolved)
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (1, 1, '2026-11-20', 'Pearl Continental, Bahawalpur', 4, 6, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Drone + batteries","done":true},{"item":"Lights + stands","done":true},{"item":"Memory cards (spare)","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (2, 1, '2026-11-21', 'Pearl Continental, Bahawalpur', 4, 6, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Drone + batteries","done":true},{"item":"Lights + stands","done":true},{"item":"Memory cards (spare)","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (3, 2, '2026-11-14', 'Bilal residence, Bahawalpur', 4, 6, '17:00', '[{"item":"Camera body x2","done":true},{"item":"35mm lens","done":true},{"item":"Drone + batteries","done":true},{"item":"Lights + stands","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (4, 3, '2026-11-15', 'Royal Palm Marquee, Bahawalpur', 4, NULL, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Lights + stands","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (5, 4, '2026-11-22', 'Chenab Club, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":true},{"item":"24-70mm lens","done":true},{"item":"85mm lens","done":true},{"item":"Lights + stands","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (6, 5, '2026-12-03', 'Hira residence, Bahawalpur', 4, NULL, '17:00', '[{"item":"Camera body","done":true},{"item":"35mm lens","done":true},{"item":"Lights","done":true}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (7, 6, '2026-12-06', 'Noor Mahal Marquee, Bahawalpur', 5, NULL, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Drone + batteries","done":false},{"item":"Lights + stands","done":false}]', 0, '')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (8, 7, '2026-11-28', 'The Grand Marquee, Bahawalpur', 4, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Drone + batteries","done":false},{"item":"Lights + stands","done":false},{"item":"Memory cards (spare)","done":false}]', 1, 'Clash on 28 Nov: Usman Ali was booked at two venues. Resolved - Hamza and Nida reassigned to Hassan Raza.')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (9, 8, '2026-11-28', 'City Palace Marquee, Bahawalpur', 5, NULL, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 1, 'Clash on 28 Nov resolved - reassigned from Usman Ali to Hassan Raza.')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (10, 9, '2026-12-05', 'Serena Hotel, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Drone + batteries","done":false},{"item":"Lights + stands","done":false}]', 0, 'Day 1 of 3')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (11, 9, '2026-12-06', 'Serena Hotel, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 0, 'Day 2 of 3')`,
  `INSERT INTO shoots (id, event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved, notes) VALUES (12, 9, '2026-12-07', 'Serena Hotel, Bahawalpur', 5, 6, '18:00', '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 0, 'Day 3 of 3')`,
  // Editing jobs (Ayesha Khan = jobs 1, 2; E1 + E3 overdue)
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (1, 1, 1, 1200, 'Editing', '2026-11-23', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (2, 3, 1, 850, 'Colour grade', '2026-11-22', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (3, 6, 2, 900, 'Editing', '2026-12-10', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (4, 4, 3, 700, 'Ready for review', '2026-11-24', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (5, 9, 2, 2500, 'Unedited', '2026-12-20', '2026-11-24')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (6, 2, 3, 600, 'Ready for review', '2026-11-18', '2026-11-18')`,
  `INSERT INTO editing_jobs (id, event_id, editor_id, photo_count, stage, due_date, updated_at) VALUES (7, 5, 2, 400, 'Ready for review', '2026-12-06', '2026-12-06')`,
  // Albums (E3 + E6 overdue; E4 has 3 revision rounds, Rs 2,000 extra charge)
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (1, 1, '12x36', 30, 'In progress', NULL, 0, 0, 'Not started', 'Pending', '2026-12-05')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (2, 2, '12x36', 25, 'Approved', '2026-11-16', 1, 0, 'Printed', 'Delivered', '2026-11-20')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (3, 3, '12x18', 20, 'In progress', NULL, 0, 0, 'Not started', 'Pending', '2026-11-18')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (4, 4, '12x36', 30, 'Proof sent', '2026-11-20', 3, 2000, 'Not started', 'Pending', '2026-12-10')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (5, 5, '12x18', 20, 'Approved', '2026-12-04', 0, 0, 'Printed', 'Delivered', '2026-12-06')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (6, 6, '12x36', 25, 'Not started', NULL, 0, 0, 'Not started', 'Pending', '2026-11-20')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (7, 7, '12x36', 30, 'Not started', NULL, 0, 0, 'Not started', 'Pending', '2027-01-15')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (8, 8, '12x18', 20, 'Not started', NULL, 0, 0, 'Not started', 'Pending', '2027-01-15')`,
  `INSERT INTO albums (id, event_id, spec, pages, design_status, proof_sent_date, revision_rounds, revision_charge, print_status, delivery_status, due_date) VALUES (9, 9, '12x36', 40, 'In progress', '2026-11-22', 1, 0, 'Not started', 'Pending', '2026-12-25')`,
  // Proofs
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (1, 1, '1934', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (2, 2, '2847', 'Approved', 'Favourites 42, rejected 8', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (3, 3, '5620', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (4, 4, '4821', 'Awaiting client', 'Favourites 18 so far', 'Round 3: brighten Walima stage shots, swap 2 group photos')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (5, 5, '9031', 'Approved', 'Favourites 30, rejected 5', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (6, 6, '7712', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (7, 7, '3345', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (8, 8, '6189', 'Not sent', '', '')`,
  `INSERT INTO proofs (id, event_id, share_code, status, selections, revision_notes) VALUES (9, 9, '7392', 'Awaiting client', 'Favourites 25 so far', 'Round 1: more Baraat candids in the album')`,
  // Deliveries
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (1, 1, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (2, 2, 'USB drive', '2026-11-18', '2026-11-20', 'Bilal', 'Signed on handover sheet', 1, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (3, 3, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (4, 4, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (5, 5, 'Drive link', '2026-12-04', '2026-12-06', 'Daniyal', 'Signed on handover sheet', 1, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (6, 6, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (7, 7, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (8, 8, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  `INSERT INTO deliveries (id, event_id, soft_copy_method, soft_copy_date, album_handover_date, receiver_name, signature_note, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (9, 9, NULL, NULL, NULL, NULL, NULL, 0, 4, 6)`,
  // Event costs (total 335,000; paid rows sum 104,000)
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (1, 1, 'Team', 45000, 1, 'Usman Ali 2 days + Omar Farooq 2 days')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (2, 1, 'Printing', 20000, 0, '12x36 album + prints')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (3, 1, 'Travel', 5000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (4, 2, 'Team', 18000, 1, 'Usman Ali + Omar Farooq')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (5, 2, 'Printing', 8000, 1, '12x36 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (6, 2, 'Travel', 2000, 1, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (7, 3, 'Team', 20000, 1, 'Usman Ali + assistant')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (8, 3, 'Printing', 8000, 0, '12x18 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (9, 3, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (10, 4, 'Team', 20000, 0, 'Hassan Raza + Omar Farooq')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (11, 4, 'Printing', 10000, 0, '12x36 album + extra pages')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (12, 4, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (13, 5, 'Team', 10000, 1, 'Usman Ali')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (14, 5, 'Printing', 4000, 0, '12x18 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (15, 5, 'Travel', 1000, 1, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (16, 6, 'Team', 20000, 0, 'Hassan Raza')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (17, 6, 'Printing', 8000, 0, '12x36 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (18, 6, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (19, 7, 'Team', 20000, 0, 'Usman Ali + Omar Farooq')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (20, 7, 'Printing', 8000, 0, '12x36 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (21, 7, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (22, 8, 'Team', 18000, 0, 'Hassan Raza')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (23, 8, 'Printing', 8000, 0, '12x18 album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (24, 8, 'Travel', 2000, 0, 'Venue travel')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (25, 9, 'Team', 50000, 0, 'Hassan Raza 3 days + Omar Farooq 3 days')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (26, 9, 'Printing', 18000, 0, '12x36 album + parent album')`,
  `INSERT INTO costs (id, event_id, category, amount, paid, note) VALUES (27, 9, 'Travel', 4000, 0, 'Venue travel 3 days')`,
  // General studio expenses (total 101,000)
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (1, 'Studio rent', 40000, NULL, '2026-11-01', 'November studio rent')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (2, 'Equipment', 25000, NULL, '2026-11-10', 'Lens rental + memory cards')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (3, 'Printing', 18000, NULL, '2026-11-15', 'Lab printing run')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (4, 'Travel', 10000, NULL, '2026-11-18', 'Fuel + venue travel')`,
  `INSERT INTO expenses (id, category, amount, event_id, expense_date, note) VALUES (5, 'Misc', 8000, NULL, '2026-11-20', 'Props and backdrops')`,
  // Attendance (sample: last two working days; today is marked from the Team page)
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (1, 1, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (2, 2, '2026-11-23', 'Absent', 'Sick')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (3, 3, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (4, 4, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (5, 5, '2026-11-23', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (6, 6, '2026-11-23', 'Leave', 'Family event')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (7, 1, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (8, 2, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (9, 3, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (10, 4, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (11, 5, '2026-11-24', 'Present', '')`,
  `INSERT INTO attendance (id, team_member_id, date, status, note) VALUES (12, 6, '2026-11-24', 'Absent', 'No show')`,
  // Settings
  `INSERT INTO settings (key, value) VALUES ('studio_name', 'Photo Studio Pipeline')`,
  `INSERT INTO settings (key, value) VALUES ('studio_phone', '0300-1234567')`,
  `INSERT INTO settings (key, value) VALUES ('preview_sla_weeks', '4')`,
  `INSERT INTO settings (key, value) VALUES ('album_sla_weeks', '6')`,
  `INSERT INTO settings (key, value) VALUES ('free_revision_rounds', '2')`,
  `INSERT INTO settings (key, value) VALUES ('extra_revision_charge', '2000')`,
  `INSERT INTO settings (key, value) VALUES ('payment_methods', 'Cash, Bank transfer, JazzCash')`
];

// src/index.js
var app = new Hono3();
var SESSION_COOKIE = "session";
var SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}
function money(n) {
  return "Rs " + Number(n || 0).toLocaleString("en-PK");
}
function todayISO() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
function waNumber(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("92") && digits.length >= 12) return digits;
  if (digits.startsWith("0")) return "92" + digits.slice(1);
  return digits;
}
function waLink(phone, text) {
  const n = waNumber(phone);
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null;
}
function waBtn(phone, text, label) {
  const link = waLink(phone, text);
  return link ? `<a class="btn-small wa" href="${link}" target="_blank" rel="noopener">${esc(label)}</a>` : "";
}
async function sha256hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}
var MODULES = [
  { slug: "dashboard", label: "Dashboard", path: "/dashboard", roles: ["owner", "manager", "editor", "photographer"] },
  { slug: "bookings", label: "Bookings", path: "/bookings", roles: ["owner", "manager"] },
  { slug: "packages", label: "Packages & Pricing", path: "/packages", roles: ["owner", "manager"] },
  { slug: "team", label: "Team", path: "/team", roles: ["owner", "manager"] },
  { slug: "calendar", label: "Shoot Calendar", path: "/calendar", roles: ["owner", "manager", "photographer"] },
  { slug: "editing", label: "Editing Queue", path: "/editing", roles: ["owner", "manager", "editor"] },
  { slug: "albums", label: "Album Pipeline", path: "/albums", roles: ["owner", "manager"] },
  { slug: "proofing", label: "Client Proofing", path: "/proofing", roles: ["owner", "manager", "editor"] },
  { slug: "delivery", label: "Delivery", path: "/delivery", roles: ["owner", "manager"] },
  { slug: "money", label: "Money & P&L", path: "/money", roles: ["owner", "manager"] },
  { slug: "expenses", label: "Expenses", path: "/expenses", roles: ["owner", "manager"] },
  { slug: "reminders", label: "Reminders", path: "/reminders", roles: ["owner", "manager"] },
  { slug: "reports", label: "Reports & Exports", path: "/reports", roles: ["owner", "manager"] },
  { slug: "settings", label: "Settings", path: "/settings", roles: ["owner"] },
  { slug: "roles", label: "Roles", path: "/roles", roles: ["owner"] }
];
function layout(user, active, title, body) {
  const links = MODULES.filter((m) => m.roles.includes(user.role)).map((m) => `<a href="${m.path}" class="${m.slug === active ? "active" : ""}">${m.label}</a>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - Photo Studio Pipeline</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:Segoe UI,system-ui,-apple-system,Arial,sans-serif;background:#14161a;color:#e8e6e3}
a{color:#f5a623}.wrap{display:flex;min-height:100vh}
.sidebar{width:230px;background:#1d2024;border-right:1px solid #333;padding:18px 12px;flex-shrink:0}
.sidebar h1{font-size:17px;color:#f5a623;margin:4px 8px 4px}.sidebar .sub{font-size:11px;color:#9a958c;margin:0 8px 16px}
.sidebar a{display:block;padding:9px 10px;border-radius:6px;color:#d8d4cd;text-decoration:none;font-size:14px;margin:1px 0}
.sidebar a:hover{background:#2a2e33}.sidebar a.active{background:#f5a623;color:#1d2024;font-weight:600}
.sidebar .who{margin-top:18px;padding:10px 8px;border-top:1px solid #333;font-size:12px;color:#9a958c}
.sidebar .who b{color:#e8e6e3}
.main{flex:1;padding:22px 26px;min-width:0}
h2{margin:0 0 14px;font-size:21px;color:#fff}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:18px}
.card{background:#23262b;border:1px solid #333;border-radius:10px;padding:16px;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.card .k{font-size:12px;color:#9a958c;text-transform:uppercase;letter-spacing:.5px}
.card .v{font-size:22px;font-weight:700;color:#fff;margin-top:4px}
.card .v.amber{color:#f5a623}.card .v.red{color:#e5484d}
table{width:100%;border-collapse:collapse;background:#1d2024;border-radius:8px;overflow:hidden;font-size:14px}
th{text-align:left;padding:10px 12px;background:#26292e;color:#f5a623;font-size:12px;text-transform:uppercase;letter-spacing:.5px}
td{padding:9px 12px;border-top:1px solid #2e3238;vertical-align:top}
tr:hover td{background:#22252a}
.badge{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600}
.b-Booked{background:#2b4a6f;color:#bcd6f7}.b-Shot{background:#4a3a1e;color:#f5d48a}
.b-Editing{background:#4a2e6f;color:#d9c2f7}.b-Proofing{background:#1e4a4a;color:#a8e6e6}
.b-Delivered{background:#1e4a2e;color:#a8e6b8}.b-Settled{background:#2e4a1e;color:#c2e6a8}
.b-Enquiry{background:#3a3a3a;color:#ccc}
.b-Cancelled{background:#3a3a3a;color:#ccc;text-decoration:line-through}
.red{color:#e5484d;font-weight:600}.green{color:#46a758;font-weight:600}
input,select,textarea{background:#14161a;border:1px solid #444;color:#e8e6e3;border-radius:6px;padding:8px 10px;font-size:14px}
button{background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:9px 16px;font-size:14px;font-weight:600;cursor:pointer}
button:hover{background:#ffb63d}
.search{margin-bottom:12px;width:280px;max-width:100%}
.form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:14px}
.form-grid label{display:block;font-size:12px;color:#9a958c;margin-bottom:4px}
.form-grid input,.form-grid select{width:100%}
.panel{background:#1d2024;border:1px solid #333;border-radius:10px;padding:18px;margin-bottom:18px;box-shadow:0 2px 8px rgba(0,0,0,.2)}
.empty{padding:22px;text-align:center;color:#9a958c;font-size:14px}
.status-select{border:1px solid #f5a623;background:#2a2417;font-weight:600;cursor:pointer}
.print-header{display:none}
.panel h3{margin:0 0 10px;font-size:15px;color:#f5a623}
.bar{height:10px;background:#333;border-radius:5px;overflow:hidden}
.bar > div{height:100%;background:#f5a623}
footer{margin-top:28px;padding-top:12px;border-top:1px solid #333;color:#8a8580;font-size:12px}
.alert{background:#3a2a12;border:1px solid #f5a623;border-radius:8px;padding:12px 14px;margin-bottom:16px;font-size:14px}
.btn-small{display:inline-block;background:#2a2e33;color:#e8e6e3;border:1px solid #444;border-radius:6px;padding:4px 10px;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;margin:1px 2px;white-space:nowrap}
.btn-small:hover{background:#33373d;color:#fff}
.btn-small.wa{background:#1e4a2e;border-color:#2e6b43;color:#a8e6b8}
.btn-small.wa:hover{background:#27603a;color:#d8f5de}
.btn-small.danger{background:#4a1e1e;border-color:#7a2e2e;color:#ffb3b3}
.btn-small.danger:hover{background:#5c2626;color:#ffd7d7}
.btn-small.amber{background:#f5a623;border-color:#f5a623;color:#1d2024}
.btn-small.amber:hover{background:#ffb63d}
.inline-form{display:inline}
.att{display:inline-block;padding:2px 8px;border-radius:10px;font-size:12px;font-weight:600}
.att-Present{background:#1e4a2e;color:#a8e6b8}.att-Absent{background:#4a1e1e;color:#ffb3b3}.att-Leave{background:#4a3a1e;color:#f5d48a}
.topbar{display:none}.overlay{display:none}
#chat-widget{position:fixed;right:16px;bottom:16px;z-index:200}
#chat-widget .chat-btn{background:#f5a623;color:#1d2024;border:0;border-radius:24px;padding:11px 18px;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.45)}
#chat-widget .chat-panel{display:none;position:fixed;right:16px;bottom:76px;width:340px;max-width:calc(100vw - 32px);height:420px;max-height:70vh;background:#1d2024;border:1px solid #444;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.6);flex-direction:column;overflow:hidden}
#chat-widget.open .chat-panel{display:flex}
#chat-widget .chat-head{background:#26292e;padding:12px 14px;font-weight:700;color:#f5a623;font-size:14px;display:flex;justify-content:space-between;align-items:center}
#chat-widget .chat-head button{background:none;border:0;color:#9a958c;font-size:18px;cursor:pointer;padding:0 4px}
#chat-widget .chat-log{flex:1;overflow-y:auto;padding:12px;font-size:14px;line-height:1.5}
#chat-widget .chat-log .msg{margin-bottom:10px;padding:8px 10px;border-radius:8px;white-space:pre-wrap}
#chat-widget .chat-log .msg.me{background:#2a2e33;margin-left:32px}
#chat-widget .chat-log .msg.bot{background:#26292e;border:1px solid #333}
#chat-widget .chat-log .msg.sys{color:#9a958c;font-size:13px}
#chat-widget .chat-form{display:flex;gap:8px;padding:10px;border-top:1px solid #333}
#chat-widget .chat-form input{flex:1}
#chat-widget .chat-form button{padding:8px 14px}
@media print{
  body{background:#fff;color:#111}
  .topbar,.sidebar,.overlay,footer,.search,button,a,.report-tabs,.no-print,.menu-btn,#chat-widget{display:none!important}
  .wrap{display:block}.main{padding:0}
  .panel,.card{border:1px solid #ccc;box-shadow:none;color:#111}
  .card .v{color:#111}
  .print-header{display:block;font-size:14px;margin-bottom:12px;color:#111}
  table{font-size:12px}
}
@media(max-width:760px){.topbar{display:flex;align-items:center;gap:10px;background:#1d2024;border-bottom:1px solid #333;padding:10px 14px;position:sticky;top:0;z-index:50}.topbar .menu-btn{background:none;border:0;color:#f5a623;font-size:24px;cursor:pointer;padding:2px 8px;line-height:1}.topbar .brand{font-size:16px;font-weight:700;color:#f5a623}.sidebar{position:fixed;top:0;left:0;height:100vh;height:100dvh;z-index:100;transform:translateX(-105%);transition:transform .25s ease;overflow-y:auto;width:260px;box-shadow:4px 0 24px rgba(0,0,0,.55)}.sidebar.open{transform:translateX(0)}.overlay.show{display:block;position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:90}.main{padding:16px}table{display:block;overflow-x:auto;white-space:nowrap}.cards{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}
</style></head><body>
<div class="print-header"><b>Photo Studio Pipeline</b> \xB7 Studio report \xB7 <span class="print-date"></span></div>
<div class="topbar"><button class="menu-btn" aria-label="Menu" onclick="document.querySelector('.sidebar').classList.toggle('open');document.querySelector('.overlay').classList.toggle('show')">\u2630</button><span class="brand">Photo Studio Pipeline</span></div>
<div class="overlay" onclick="document.querySelector('.sidebar').classList.remove('open');this.classList.remove('show')"></div>
<div class="wrap">
<nav class="sidebar"><h1>Photo Studio Pipeline</h1><p class="sub">Studio OS</p>${links}
<div class="who">Signed in as<br><b>${esc(user.display_name)}</b> (${esc(user.role)})<br>
<a href="/logout" style="margin-top:8px;color:#f5a623">Log out</a></div></nav>
<main class="main"><h2>${esc(title)}</h2>${body}
<footer>Yaadein waqt par, har dafa.</footer></main></div>
<div id="chat-widget">
  <div class="chat-panel"><div class="chat-head"><span>Studio Chat</span><button type="button" onclick="document.getElementById('chat-widget').classList.remove('open')">\xD7</button></div>
  <div class="chat-log" id="chat-log"><div class="msg sys">Ask about bookings, packages, team or money \u2014 I answer from the studio's live data.</div></div>
  <div class="chat-form"><input id="chat-input" placeholder="Ask something\u2026" maxlength="1000"><button type="button" id="chat-send">Send</button></div></div>
  <button type="button" class="chat-btn" onclick="document.getElementById('chat-widget').classList.toggle('open')">Studio Chat</button>
</div>
<script>
// Double-submit protection (client side): disable the submit button on every
// form as soon as it is submitted and show "Saving...". The server also
// enforces a single-use token per form (idempotency_keys), so even a fast
// double-click can never create a duplicate row.
document.querySelectorAll('form').forEach(function(f){
  f.addEventListener('submit',function(){
    f.querySelectorAll('button[type="submit"],input[type="submit"]').forEach(function(b){
      b.disabled=true; if(b.tagName==='BUTTON') b.textContent='Saving...';
    });
  });
});
document.querySelectorAll('.print-date').forEach(function(el){el.textContent=new Date().toLocaleDateString('en-GB');});
document.querySelectorAll('.sidebar a').forEach(function(a){a.addEventListener('click',function(){document.querySelector('.sidebar').classList.remove('open');var o=document.querySelector('.overlay');if(o)o.classList.remove('show');});});
document.querySelectorAll('input[data-search]').forEach(function(inp){
  inp.addEventListener('input',function(){
    var q=inp.value.toLowerCase();
    document.querySelectorAll(inp.getAttribute('data-search')+' tbody tr').forEach(function(r){
      r.style.display=r.textContent.toLowerCase().includes(q)?'':'none';
    });
  });
});
// Studio chatbot (Groq): answers from the studio's live D1 data, scoped to
// the signed-in user's role. With no Groq key the server says so.
(function(){
  var input=document.getElementById('chat-input'), log=document.getElementById('chat-log');
  if(!input||!log) return;
  function addMsg(cls,text){var d=document.createElement('div');d.className='msg '+cls;d.textContent=text;log.appendChild(d);log.scrollTop=log.scrollHeight;}
  async function send(){
    var q=input.value.trim(); if(!q) return; input.value='';
    addMsg('me',q); var thinking=document.createElement('div');thinking.className='msg sys';thinking.textContent='Thinking\u2026';log.appendChild(thinking);log.scrollTop=log.scrollHeight;
    try{
      var res=await fetch('/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:q})});
      var data=await res.json();
      log.removeChild(thinking);
      addMsg('bot', data.reply || 'Sorry, no reply.');
      if(data.connected===false){ addMsg('sys','Chatbot not connected yet \u2014 ask the owner to add the Groq API key in Settings.'); }
    }catch(e){ log.removeChild(thinking); addMsg('bot','Sorry, the chatbot is having trouble right now.'); }
  }
  document.getElementById('chat-send').addEventListener('click',send);
  input.addEventListener('keydown',function(e){if(e.key==='Enter')send();});
})();
<\/script></body></html>`;
}
function loginPage(error) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in - Photo Studio Pipeline</title>
<style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#1d2024;border:1px solid #333;border-radius:10px;padding:32px 30px;width:360px;max-width:92vw}
h1{color:#f5a623;font-size:20px;margin:0 0 4px}p{color:#9a958c;font-size:13px;margin:0 0 20px}
label{display:block;font-size:12px;color:#9a958c;margin:12px 0 4px}
input{width:100%;background:#14161a;border:1px solid #444;color:#e8e6e3;border-radius:6px;padding:10px;font-size:15px;box-sizing:border-box}
button{width:100%;margin-top:20px;background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:11px;font-size:15px;font-weight:700;cursor:pointer}
.err{background:#4a1e1e;border:1px solid #e5484d;color:#ffb3b3;border-radius:6px;padding:10px;font-size:14px;margin-bottom:6px}
.demo{margin-top:18px;font-size:12px;color:#8a8580;border-top:1px solid #333;padding-top:12px;line-height:1.7}
footer{margin-top:18px;color:#8a8580;font-size:12px;text-align:center}
</style></head><body><div class="box"><h1>Photo Studio Pipeline</h1>
<p>Sign in to the studio system.</p>
${error ? `<div class="err">${esc(error)}</div>` : ""}
<form method="POST" action="/login">
<label for="username">Username</label><input id="username" name="username" required autocomplete="username">
<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
<button type="submit">Sign in</button></form>
<div class="demo">Demo accounts<br>owner / studio123 (full access)<br>manager / manager123 (no Settings/Roles)<br>editor / edit123 (assigned jobs only)<br>photographer / shoot123 (own shoots only)</div>
<footer>Yaadein waqt par, har dafa.</footer></div></body></html>`;
}
async function currentUser(c) {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const row = await c.env.DB.prepare(
    "SELECT u.id, u.username, u.role, u.display_name, u.team_member_id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?"
  ).bind(token, Date.now()).first();
  return row || null;
}
app.use(async (c, next) => {
  const path = c.req.path;
  if (path === "/" || path === "/login" || path === "/logout" || path.startsWith("/proof/") || path === "/webhooks/didit" || path === "/verify/done") {
    await next();
    return;
  }
  const user = await currentUser(c);
  if (!user) return c.redirect("/login", 302);
  c.set("user", user);
  await next();
});
function requireRole(...roles) {
  return async (c, next) => {
    const user = c.get("user");
    if (!user || !roles.includes(user.role)) {
      return c.html(layout(
        user || { display_name: "Guest", role: "none" },
        "",
        "Not allowed",
        '<div class="alert">You do not have access to this section.</div>'
      ), 403);
    }
    await next();
  };
}
async function dbAll(c, sql, ...params) {
  const r = await c.env.DB.prepare(sql).bind(...params).all();
  return r.results || [];
}
async function dbFirst(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).first();
}
async function dbRun(c, sql, ...params) {
  return c.env.DB.prepare(sql).bind(...params).run();
}
async function getSetting(c, key, fallback) {
  const row = await dbFirst(c, "SELECT value FROM settings WHERE key = ?", key);
  return row ? row.value : fallback;
}
async function getSettings(c, keys) {
  const rows = await dbAll(c, `SELECT key, value FROM settings WHERE key IN (${keys.map(() => "?").join(",")})`, ...keys);
  const out = {};
  for (const k of keys) out[k] = "";
  for (const r of rows) out[r.key] = r.value;
  return out;
}
function normCnic(raw2) {
  const digits = String(raw2 || "").replace(/\D/g, "");
  return digits.length === 13 ? digits : null;
}
function fmtCnic(digits) {
  const d = String(digits || "");
  return d.length === 13 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : d;
}
async function idemToken(c, action) {
  await dbRun(c, "DELETE FROM idempotency_keys WHERE created_at < ?", Date.now() - 864e5);
  const key = randomToken();
  await dbRun(c, "INSERT INTO idempotency_keys (key, action, created_at, used_at) VALUES (?, ?, ?, 0)", key, action, Date.now());
  return key;
}
async function consumeIdem(c, key, action) {
  if (!key) return { ok: false, reason: "missing" };
  const r = await dbRun(c, "UPDATE idempotency_keys SET used_at = ? WHERE key = ? AND action = ? AND used_at = 0", Date.now(), key, action);
  return r.meta && r.meta.changes > 0 ? { ok: true } : { ok: false, reason: "reused" };
}
function idemError(reason) {
  return reason === "missing" ? "This form is out of date \u2014 please reload the page and try again." : "This was already submitted \u2014 no duplicate was created. Go back to see the result.";
}
async function findConflicts(c, date, photographerId, videographerId, excludeEventId) {
  const ex = excludeEventId || 0;
  const blocks = [];
  const evs = await dbAll(c, `SELECT id, couple, event_type, photographer_id, videographer_id FROM events
    WHERE event_date = ? AND status != 'Cancelled' AND id != ?`, date, ex);
  for (const e of evs) {
    if (photographerId && e.photographer_id === photographerId) blocks.push(`${e.couple} (${e.event_type}) already has this photographer on ${date}`);
    if (videographerId && e.videographer_id === videographerId) blocks.push(`${e.couple} (${e.event_type}) already has this videographer on ${date}`);
  }
  const shoots = await dbAll(c, `SELECT s.photographer_id, s.videographer_id, e.couple FROM shoots s
    JOIN events e ON e.id = s.event_id WHERE s.shoot_date = ? AND e.status != 'Cancelled' AND e.id != ?`, date, ex);
  for (const s of shoots) {
    if (photographerId && s.photographer_id === photographerId) blocks.push(`${s.couple} already has this photographer shooting on ${date}`);
    if (videographerId && s.videographer_id === videographerId) blocks.push(`${s.couple} already has this videographer shooting on ${date}`);
  }
  const warnings = [];
  if (evs.length > 0 && blocks.length === 0) {
    warnings.push(`${evs.length} other event(s) already booked on ${date}: ${evs.map((e) => e.couple).join(", ")}`);
  }
  return { blocks: [...new Set(blocks)], warnings };
}
var GCAL_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
var GCAL_TOKEN_URL = "https://oauth2.googleapis.com/token";
var GCAL_API = "https://www.googleapis.com/calendar/v3";
var GCAL_SCOPE = "https://www.googleapis.com/auth/calendar";
function gcalRedirectUri(c) {
  return new URL("/settings/calendar/callback", c.req.url).toString();
}
async function gcalAccessToken(c) {
  const row = await dbFirst(c, "SELECT * FROM calendar_tokens WHERE id = 1");
  if (!row || !row.access_token) return null;
  if (row.expires_at && row.expires_at > Date.now() + 6e4) return row.access_token;
  if (!row.refresh_token) return null;
  try {
    const s = await getSettings(c, ["gcal_client_id", "gcal_client_secret"]);
    const res = await fetch(GCAL_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: s.gcal_client_id, client_secret: s.gcal_client_secret, refresh_token: row.refresh_token, grant_type: "refresh_token" })
    });
    if (!res.ok) return null;
    const data = await res.json();
    await dbRun(c, "UPDATE calendar_tokens SET access_token = ?, expires_at = ? WHERE id = 1", data.access_token, Date.now() + (data.expires_in || 3600) * 1e3);
    return data.access_token;
  } catch {
    return null;
  }
}
function gcalEventBody(ev, studio) {
  const day = ev.event_date;
  const time = (ev.event_time || "18:00").slice(0, 5);
  const start = /* @__PURE__ */ new Date(`${day}T${time}:00+05:00`);
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1e3);
  return {
    summary: `${ev.couple} \u2014 ${ev.event_type} (${studio})`,
    description: `Package ${ev.total ? "Rs " + Number(ev.total).toLocaleString("en-PK") : ""} \xB7 advance Rs ${Number(ev.advance || 0).toLocaleString("en-PK")} \xB7 balance Rs ${Number(ev.balance || 0).toLocaleString("en-PK")}${ev.phone ? ` \xB7 client ${ev.phone}` : ""}`,
    location: ev.venue || "",
    start: { dateTime: start.toISOString(), timeZone: "Asia/Karachi" },
    end: { dateTime: end.toISOString(), timeZone: "Asia/Karachi" }
  };
}
async function gcalCreate(c, ev) {
  try {
    const token = await gcalAccessToken(c);
    if (!token) return;
    const studio = await getSetting(c, "studio_name", "Photo Studio Pipeline");
    const res = await fetch(`${GCAL_API}/calendars/primary/events`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(gcalEventBody(ev, studio))
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data.id) await dbRun(c, "UPDATE events SET gcal_event_id = ? WHERE id = ?", data.id, ev.id);
  } catch {
  }
}
async function gcalUpdate(c, ev) {
  try {
    if (!ev.gcal_event_id) return gcalCreate(c, ev);
    const token = await gcalAccessToken(c);
    if (!token) return;
    const studio = await getSetting(c, "studio_name", "Photo Studio Pipeline");
    await fetch(`${GCAL_API}/calendars/primary/events/${encodeURIComponent(ev.gcal_event_id)}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(gcalEventBody(ev, studio))
    });
  } catch {
  }
}
async function gcalDelete(c, ev) {
  try {
    if (!ev.gcal_event_id) return;
    const token = await gcalAccessToken(c);
    if (!token) return;
    await fetch(`${GCAL_API}/calendars/primary/events/${encodeURIComponent(ev.gcal_event_id)}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` }
    });
    await dbRun(c, "UPDATE events SET gcal_event_id = NULL WHERE id = ?", ev.id);
  } catch {
  }
}
var DIDIT_API = "https://verification.didit.me";
var DIDIT_STATUSES = ["unverified", "pending", "verified", "rejected"];
function diditStatusFromDidit(s) {
  switch (String(s || "")) {
    case "Approved":
      return "verified";
    case "Declined":
      return "rejected";
    case "In Review":
    case "In Progress":
    case "Not Started":
    case "Resubmitted":
    case "Awaiting User":
      return "pending";
    case "Abandoned":
    case "Expired":
    case "Kyc Expired":
      return "unverified";
    default:
      return "pending";
  }
}
function diditBadge(status) {
  const s = DIDIT_STATUSES.includes(status) ? status : "unverified";
  const label = { unverified: "Not verified", pending: "Verification pending", verified: "ID verified", rejected: "Verification rejected" }[s];
  const cls = { unverified: "b-Enquiry", pending: "b-Proofing", verified: "b-Settled", rejected: "b-Cancelled" }[s];
  return `<span class="badge ${cls}">${label}</span>`;
}
async function diditConfig(c) {
  const s = await getSettings(c, ["didit_api_key", "didit_workflow_id", "didit_webhook_secret", "didit_webhook_secret_prev"]);
  return {
    apiKey: (c.env.DIDIT_API_KEY || s.didit_api_key || "").trim(),
    workflowId: (c.env.DIDIT_WORKFLOW_ID || s.didit_workflow_id || "").trim(),
    webhookSecret: (c.env.DIDIT_WEBHOOK_SECRET || s.didit_webhook_secret || "").trim(),
    webhookSecretPrev: (c.env.DIDIT_WEBHOOK_SECRET_PREV || s.didit_webhook_secret_prev || "").trim(),
    apiKeyFromWorker: !!c.env.DIDIT_API_KEY,
    workflowIdFromWorker: !!c.env.DIDIT_WORKFLOW_ID,
    webhookSecretFromWorker: !!c.env.DIDIT_WEBHOOK_SECRET
  };
}
async function diditCreateSession(c, ev) {
  const cfg = await diditConfig(c);
  if (!cfg.apiKey || !cfg.workflowId) return { ok: false, reason: "not-connected" };
  try {
    const origin = new URL(c.req.url).origin;
    const res = await fetch(`${DIDIT_API}/v3/session/`, {
      method: "POST",
      headers: { "x-api-key": cfg.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        workflow_id: cfg.workflowId,
        vendor_data: `event:${ev.id}`,
        callback: `${origin}/verify/done`,
        metadata: { couple: ev.couple, event_type: ev.event_type, event_date: ev.event_date },
        ...ev.phone ? { contact_details: { phone: ev.phone } } : {}
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.session_id || !data.url) {
      return { ok: false, reason: "api-error", detail: data.detail || data.message || `Didit returned HTTP ${res.status}` };
    }
    return { ok: true, url: data.url, session_id: data.session_id };
  } catch (e) {
    return { ok: false, reason: "network-error", detail: String(e && e.message ? e.message : e) };
  }
}
function parseJsonKeepNumbers(text) {
  let i = 0;
  function ws() {
    while (i < text.length && /\s/.test(text[i])) i++;
  }
  function parseValue() {
    ws();
    const ch = text[i];
    if (ch === "{") {
      i++;
      const obj = {};
      ws();
      if (text[i] === "}") {
        i++;
        return obj;
      }
      while (true) {
        ws();
        const key = parseString();
        ws();
        if (text[i] !== ":") throw new Error("bad json");
        i++;
        obj[key] = parseValue();
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return obj;
        }
        throw new Error("bad json");
      }
    }
    if (ch === "[") {
      i++;
      const arr = [];
      ws();
      if (text[i] === "]") {
        i++;
        return arr;
      }
      while (true) {
        arr.push(parseValue());
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") {
          i++;
          return arr;
        }
        throw new Error("bad json");
      }
    }
    if (ch === '"') return parseString();
    if (text.startsWith("true", i)) {
      i += 4;
      return true;
    }
    if (text.startsWith("false", i)) {
      i += 5;
      return false;
    }
    if (text.startsWith("null", i)) {
      i += 4;
      return null;
    }
    const m = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) throw new Error("bad json");
    i += m[0].length;
    return { __num: m[0] };
  }
  function parseString() {
    if (text[i] !== '"') throw new Error("bad json");
    i++;
    let out = "";
    while (i < text.length) {
      const ch = text[i++];
      if (ch === '"') return out;
      if (ch === "\\") {
        const e = text[i++];
        if (e === "u") {
          out += String.fromCharCode(parseInt(text.slice(i, i + 4), 16));
          i += 4;
        } else out += { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "	" }[e] || e;
      } else out += ch;
    }
    throw new Error("bad json");
  }
  const v = parseValue();
  ws();
  if (i !== text.length) throw new Error("bad json");
  return v;
}
function canonJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonJson).join(",")}]`;
  if (v && typeof v === "object") {
    if ("__num" in v) {
      const n = v.__num;
      return /^-?\d+\.0+(?:[eE][+-]?\d+)?$/.test(n) ? String(parseInt(n, 10)) : n;
    }
    const enc = new TextEncoder();
    const cmp = (a, b) => {
      const x = enc.encode(a), y = enc.encode(b);
      const n = Math.min(x.length, y.length);
      for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] - y[i];
      return x.length - y.length;
    };
    const keys = Object.keys(v).sort(cmp);
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonJson(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}
async function hmacHex(secret, data) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function jsonScalar(v) {
  if (v && typeof v === "object" && "__num" in v) return v.__num;
  return v;
}
async function verifyDiditSignature(cfg, rawBody, parsed, headers) {
  const secrets = [cfg.webhookSecret, cfg.webhookSecretPrev].filter(Boolean);
  if (secrets.length === 0) return false;
  const get = (name) => headers.get(name) || "";
  const v2 = [get("x-signature-v2"), get("x-signature-v2-previous")].filter(Boolean);
  const v1 = [get("x-signature"), get("x-signature-previous")].filter(Boolean);
  const simple = [get("x-signature-simple"), get("x-signature-simple-previous")].filter(Boolean);
  const canonical = canonJson(parsed);
  const simpleStr = `${jsonScalar(parsed.timestamp) || ""}:${parsed.session_id || ""}:${parsed.status || ""}:${parsed.webhook_type || ""}`;
  for (const secret of secrets) {
    for (const sig of v2) {
      if (timingSafeEqual(await hmacHex(secret, canonical), sig.toLowerCase())) return true;
    }
    for (const sig of v1) {
      if (timingSafeEqual(await hmacHex(secret, rawBody), sig.toLowerCase())) return true;
    }
    for (const sig of simple) {
      if (timingSafeEqual(await hmacHex(secret, simpleStr), sig.toLowerCase())) return true;
    }
  }
  return false;
}
var GROQ_API = "https://api.groq.com/openai/v1/chat/completions";
async function groqConfig(c) {
  const s = await getSettings(c, ["groq_api_key", "groq_model"]);
  return {
    apiKey: (c.env.GROQ_API_KEY || s.groq_api_key || "").trim(),
    model: (s.groq_model || "openai/gpt-oss-120b").trim(),
    apiKeyFromWorker: !!c.env.GROQ_API_KEY
  };
}
async function chatContext(c, user) {
  const today = todayISO();
  if (user.role === "editor") {
    const jobs = await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date FROM editing_jobs j JOIN events e ON e.id = j.event_id WHERE j.editor_id = ? ORDER BY j.due_date`, user.team_member_id);
    const att = await dbFirst(c, "SELECT * FROM attendance WHERE team_member_id = ? AND date = ?", user.team_member_id, today);
    const lines = jobs.map((j) => `- ${j.couple} (${j.event_type}, ${j.event_date}): ${j.photo_count} photos, stage ${j.stage}, due ${j.due_date}`).join("\n") || "No editing jobs assigned.";
    return `You are ${user.display_name} (editor). Your editing jobs:
${lines}
Your attendance today: ${att ? att.status : "not marked"}.`;
  }
  if (user.role === "photographer") {
    const shoots = await dbAll(c, `SELECT s.*, e.couple, e.event_type FROM shoots s JOIN events e ON e.id = s.event_id WHERE s.photographer_id = ? ORDER BY s.shoot_date`, user.team_member_id);
    const att = await dbFirst(c, "SELECT * FROM attendance WHERE team_member_id = ? AND date = ?", user.team_member_id, today);
    const lines = shoots.map((s) => `- ${s.shoot_date} ${s.time || ""}: ${s.couple} (${s.event_type}) at ${s.venue || "venue TBD"}`).join("\n") || "No shoots assigned.";
    return `You are ${user.display_name} (photographer). Your shoots:
${lines}
Your attendance today: ${att ? att.status : "not marked"}.`;
  }
  const [totals, upcoming, overdue, team, pkgs, attToday] = await Promise.all([
    dbFirst(c, "SELECT COUNT(*) n, COALESCE(SUM(total),0) total, COALESCE(SUM(advance),0) adv, COALESCE(SUM(CASE WHEN balance_due=1 THEN balance ELSE 0 END),0) due FROM events WHERE status != 'Cancelled'"),
    dbAll(c, "SELECT couple, event_type, event_date, balance FROM events WHERE event_date >= ? AND status != 'Cancelled' ORDER BY event_date LIMIT 5", today),
    dbFirst(c, "SELECT COUNT(*) n FROM albums a JOIN events e ON e.id = a.event_id WHERE a.due_date < ? AND a.delivery_status != 'Delivered' AND e.status != 'Cancelled'", today),
    dbAll(c, "SELECT name, role, phone FROM team ORDER BY role, name"),
    dbAll(c, "SELECT name, price FROM packages ORDER BY price"),
    dbAll(c, "SELECT t.name, a.status FROM attendance a JOIN team t ON t.id = a.team_member_id WHERE a.date = ? ORDER BY t.name", today)
  ]);
  return `Studio totals (active bookings only): ${totals.n} events, package total Rs ${totals.total}, advance received Rs ${totals.adv}, outstanding (due) Rs ${totals.due}, overdue albums ${overdue.n}.
Upcoming events:
${upcoming.map((e) => `- ${e.couple} (${e.event_type}, ${e.event_date}), balance Rs ${e.balance}`).join("\n") || "None."}
Team:
${team.map((t) => `- ${t.name} (${t.role})${t.phone ? `, ${t.phone}` : ""}`).join("\n")}
Packages:
${pkgs.map((p) => `- ${p.name}: Rs ${p.price}`).join("\n")}
Attendance today: ${attToday.map((a) => `${a.name}: ${a.status}`).join(", ") || "nobody marked yet"}.`;
}
app.get("/", (c) => c.redirect("/dashboard", 302));
app.get("/login", async (c) => {
  if (await currentUser(c)) return c.redirect("/dashboard", 302);
  return c.html(loginPage(""));
});
app.post("/login", async (c) => {
  const form = await c.req.parseBody();
  const username = String(form.username || "").trim();
  const password = String(form.password || "");
  const user = await dbFirst(c, "SELECT * FROM users WHERE username = ?", username);
  const hash = await sha256hex(password);
  if (!user || user.password_hash !== hash) {
    return c.html(loginPage("Wrong username or password"), 401);
  }
  const token = randomToken();
  await dbRun(
    c,
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
    token,
    user.id,
    Date.now(),
    Date.now() + SESSION_TTL_MS
  );
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    path: "/",
    sameSite: "Lax",
    maxAge: Math.floor(SESSION_TTL_MS / 1e3)
  });
  return c.redirect("/dashboard", 302);
});
app.get("/logout", async (c) => {
  const token = getCookie(c, SESSION_COOKIE);
  if (token) await dbRun(c, "DELETE FROM sessions WHERE id = ?", token);
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
  return c.redirect("/login", 302);
});
app.get("/proof/:eventId", async (c) => {
  const ev = await dbFirst(c, "SELECT id, couple, event_type, event_date FROM events WHERE id = ?", c.req.param("eventId"));
  if (!ev) return c.text("Proof not found", 404);
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Client proof - ${esc(ev.couple)}</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#1d2024;border:1px solid #333;border-radius:10px;padding:32px;width:360px;max-width:92vw}
h1{color:#f5a623;font-size:18px;margin:0 0 6px}p{color:#9a958c;font-size:13px}
input{width:100%;background:#14161a;border:1px solid #444;color:#e8e6e3;border-radius:6px;padding:10px;font-size:16px;box-sizing:border-box}
button{width:100%;margin-top:14px;background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:11px;font-size:15px;font-weight:700;cursor:pointer}
</style></head><body><div class="box"><h1>Proof gallery</h1>
<p>${esc(ev.couple)} \u2014 ${esc(ev.event_type)}, ${esc(ev.event_date)}<br>Enter the 4-digit code shared with you.</p>
<form method="POST" action="/proof/${ev.id}"><input name="code" inputmode="numeric" maxlength="4" required placeholder="4-digit code"><button type="submit">View proof</button></form>
</div></body></html>`);
});
app.post("/proof/:eventId", async (c) => {
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("eventId"));
  const proof = ev ? await dbFirst(c, "SELECT * FROM proofs WHERE event_id = ?", ev.id) : null;
  const form = await c.req.parseBody();
  if (!ev || !proof || String(form.code || "") !== proof.share_code) {
    return c.text("Wrong code", 403);
  }
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Proof - ${esc(ev.couple)}</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;padding:24px}
.box{max-width:640px;margin:0 auto;background:#1d2024;border:1px solid #333;border-radius:10px;padding:24px}
h1{color:#f5a623;font-size:19px;margin:0 0 8px}.row{padding:8px 0;border-top:1px solid #2e3238;font-size:14px}
.k{color:#9a958c;font-size:12px;text-transform:uppercase}
</style></head><body><div class="box"><h1>Proof gallery \u2014 ${esc(ev.couple)}</h1>
<p>${esc(ev.event_type)} \xB7 ${esc(ev.event_date)} \xB7 ${esc(ev.venue || "")}</p>
<div class="row"><div class="k">Proof status</div>${esc(proof.status)}</div>
<div class="row"><div class="k">Your selections</div>${esc(proof.selections || "No selections yet")}</div>
<div class="row"><div class="k">Revision notes</div>${esc(proof.revision_notes || "None")}</div>
<p style="color:#9a958c;font-size:13px">Reply to the studio with your favourite photo numbers and any revision notes.</p>
</div></body></html>`);
});
app.post("/webhooks/didit", async (c) => {
  const cfg = await diditConfig(c);
  const rawBody = await c.req.text();
  let parsed;
  try {
    parsed = parseJsonKeepNumbers(rawBody);
  } catch {
    return c.json({ error: "invalid json" }, 400);
  }
  const ts = parseInt(c.req.header("x-timestamp") || String(jsonScalar(parsed.timestamp) || ""), 10);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1e3 - ts) > 300) {
    return c.json({ error: "stale timestamp" }, 401);
  }
  if (!await verifyDiditSignature(cfg, rawBody, parsed, c.req.raw.headers)) {
    return c.json({ error: "bad signature" }, 401);
  }
  const eventId = String(parsed.event_id || "");
  if (eventId) {
    const seen = await dbFirst(c, "SELECT event_id FROM webhook_events WHERE event_id = ?", eventId);
    if (seen) return c.json({ ok: true, duplicate: true });
    await dbRun(c, "INSERT INTO webhook_events (event_id, received_at) VALUES (?, ?)", eventId, Date.now());
  }
  const isTest = (c.req.header("x-didit-test-webhook") || "") === "true";
  if (parsed.webhook_type === "status.updated" && !isTest) {
    const sessionId = String(parsed.session_id || "");
    const vendorData = String(parsed.vendor_data || "");
    const match2 = /^event:(\d+)$/.exec(vendorData);
    let ev = null;
    if (sessionId) ev = await dbFirst(c, "SELECT * FROM events WHERE didit_session_id = ?", sessionId);
    if (!ev && match2) ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", match2[1]);
    if (ev) {
      const newStatus = diditStatusFromDidit(parsed.status);
      const terminal = ev.didit_status === "verified" || ev.didit_status === "rejected";
      if (!terminal || newStatus === "verified" || newStatus === "rejected") {
        await dbRun(c, "UPDATE events SET didit_status = ? WHERE id = ?", newStatus, ev.id);
      }
    }
  }
  return c.json({ ok: true });
});
app.get("/webhooks/didit", async (c) => {
  return c.redirect(`/verify/done?${new URL(c.req.url).searchParams.toString()}`, 302);
});
app.get("/verify/done", async (c) => {
  const status = c.req.query("status") || "";
  const msg = status === "Approved" ? "Thank you \u2014 your ID has been verified." : status === "Declined" ? "Your ID could not be verified. The studio will contact you." : status ? `Verification status: ${status}. The studio will contact you if anything else is needed.` : "Thank you \u2014 your verification is complete. The studio will contact you if anything else is needed.";
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verification complete - Photo Studio Pipeline</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#14161a;color:#e8e6e3;display:flex;min-height:100vh;align-items:center;justify-content:center}
.box{background:#1d2024;border:1px solid #333;border-radius:10px;padding:32px;width:380px;max-width:92vw;text-align:center}
h1{color:#f5a623;font-size:19px;margin:0 0 10px}p{color:#d8d4cd;font-size:14px;line-height:1.6}
</style></head><body><div class="box"><h1>Verification complete</h1><p>${esc(msg)}</p></div></body></html>`);
});
app.post("/chat", async (c) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login", 302);
  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ connected: false, reply: "Send a message to chat." }, 400);
  }
  const message = String(body.message || "").slice(0, 1e3).trim();
  if (!message) return c.json({ connected: false, reply: "Send a message to chat." }, 400);
  const cfg = await groqConfig(c);
  if (!cfg.apiKey) {
    return c.json({ connected: false, reply: "Chatbot not connected yet \u2014 ask the owner to add the Groq API key in Settings." });
  }
  const context = await chatContext(c, user);
  try {
    const res = await fetch(GROQ_API, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: "system", content: `You are the Photo Studio Pipeline assistant, a helpful studio helper. Answer ONLY from the studio data below \u2014 never invent bookings, amounts or dates. If the answer is not in the data, say so plainly. Keep answers short and in plain English. Never reveal anything outside the data given (it is already scoped to this user's role).

STUDIO DATA:
${context}` },
          { role: "user", content: message }
        ],
        temperature: 0.3,
        max_tokens: 600
      })
    });
    const data = await res.json().catch(() => ({}));
    const reply = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!res.ok || !reply) return c.json({ connected: true, reply: "Sorry, the chatbot is having trouble right now. Please try again." });
    return c.json({ connected: true, reply: String(reply).slice(0, 2e3) });
  } catch {
    return c.json({ connected: true, reply: "Sorry, the chatbot is having trouble right now. Please try again." });
  }
});
app.get("/dashboard", async (c) => {
  const user = c.get("user");
  const today = todayISO();
  const selfAttPanel = async () => {
    if (!user.team_member_id) return "";
    const myAtt = await dbFirst(c, "SELECT * FROM attendance WHERE team_member_id = ? AND date = ?", user.team_member_id, today);
    const btns = await Promise.all(ATT_STATUSES.map(async (s) => {
      const tok = await idemToken(c, "attendance:self");
      return `<form class="inline-form" method="POST" action="/attendance/self"><input type="hidden" name="_idem" value="${tok}"><input type="hidden" name="status" value="${s}"><button class="btn-small${myAtt && myAtt.status === s ? " amber" : ""}" type="submit">${s}</button></form>`;
    }));
    return `<div class="panel"><h3>My attendance \u2014 today (${today})</h3>
      ${myAtt ? `<p>Marked: <span class="att att-${esc(myAtt.status)}">${esc(myAtt.status)}</span></p>` : '<p style="color:#9a958c">Not marked yet \u2014 tap one:</p>'}
      <p>${btns.join(" ")}</p></div>`;
  };
  if (user.role === "editor") {
    const jobs = await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date, p.status AS proof_status
      FROM editing_jobs j JOIN events e ON e.id = j.event_id
      LEFT JOIN proofs p ON p.event_id = e.id WHERE j.editor_id = ? ORDER BY j.due_date`, user.team_member_id);
    const rows = jobs.map((j) => {
      const overdue = j.due_date < today && j.stage !== "Ready for review";
      return `<tr><td>${esc(j.couple)}</td><td>${esc(j.event_type)} \xB7 ${esc(j.event_date)}</td><td>${j.photo_count} photos</td><td>${esc(j.stage)}</td><td class="${overdue ? "red" : ""}">${esc(j.due_date)}${overdue ? " OVERDUE" : ""}</td><td>${esc(j.proof_status || "Not sent")}</td></tr>`;
    }).join("");
    return c.html(layout(user, "dashboard", "Dashboard", `
      ${await selfAttPanel()}
      <div class="panel"><h3>My editing jobs (${jobs.length})</h3>
      <table><thead><tr><th>Event</th><th>Type \xB7 Date</th><th>Photos</th><th>Stage</th><th>Due</th><th>Proofing</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No jobs assigned.</td></tr>'}</tbody></table></div>
      <p style="color:#9a958c;font-size:13px">You see only your assigned editing jobs and their proofing status.</p>`));
  }
  if (user.role === "photographer") {
    const shoots = await dbAll(c, `SELECT s.*, e.couple, e.event_type FROM shoots s JOIN events e ON e.id = s.event_id
      WHERE s.photographer_id = ? ORDER BY s.shoot_date`, user.team_member_id);
    const rows = shoots.map((s) => {
      const list = JSON.parse(s.checklist || "[]");
      const done = list.filter((i) => i.done).length;
      return `<tr><td>${esc(s.shoot_date)}</td><td>${esc(s.couple)} \u2014 ${esc(s.event_type)}</td><td>${esc(s.venue || "")}</td><td>${esc(s.time || "")}</td><td>Checklist ${done}/${list.length}</td></tr>`;
    }).join("");
    return c.html(layout(user, "dashboard", "Dashboard", `
      ${await selfAttPanel()}
      <div class="panel"><h3>My shoots (${shoots.length})</h3>
      <table><thead><tr><th>Date</th><th>Event</th><th>Venue</th><th>Time</th><th>Checklist</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No shoots assigned.</td></tr>'}</tbody></table></div>
      <p style="color:#9a958c;font-size:13px">You see only your own shoots, with date, venue and checklist.</p>`));
  }
  const weekStart = today;
  const weekEnd = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const [eventsWeek, shootsToday, overdueAlbums, outstanding, advance, upcoming, workload, attToday] = await Promise.all([
    dbFirst(c, "SELECT COUNT(*) n FROM events WHERE event_date BETWEEN ? AND ? AND status != 'Cancelled'", weekStart, weekEnd),
    dbFirst(c, "SELECT COUNT(*) n FROM shoots s JOIN events e ON e.id = s.event_id WHERE s.shoot_date = ? AND e.status != 'Cancelled'", today),
    dbFirst(c, "SELECT COUNT(*) n FROM albums a JOIN events e ON e.id = a.event_id WHERE a.due_date < ? AND a.delivery_status != 'Delivered' AND e.status != 'Cancelled'", today),
    dbFirst(c, "SELECT COALESCE(SUM(balance),0) s FROM events WHERE balance_due = 1 AND status != 'Cancelled'"),
    dbFirst(c, "SELECT COALESCE(SUM(advance),0) s FROM events WHERE status != 'Cancelled'"),
    dbAll(c, `SELECT e.couple, e.event_type, e.event_date, a.due_date FROM events e JOIN albums a ON a.event_id = e.id
      WHERE a.delivery_status != 'Delivered' AND a.due_date >= ? AND e.status != 'Cancelled' ORDER BY a.due_date LIMIT 5`, today),
    dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos
      FROM team t LEFT JOIN editing_jobs j ON j.editor_id = t.id AND j.stage != 'Ready for review'
      WHERE t.role = 'editor' GROUP BY t.id ORDER BY photos DESC`),
    dbAll(c, `SELECT t.name, a.status FROM attendance a JOIN team t ON t.id = a.team_member_id WHERE a.date = ? ORDER BY t.name`, today)
  ]);
  const attStrip = attToday.length ? attToday.map((a) => `${esc(a.name)}: <span class="att att-${esc(a.status)}">${esc(a.status)}</span>`).join(" \xB7 ") : "Nobody marked yet today.";
  const maxPhotos = Math.max(1, ...workload.map((w) => w.photos));
  const bars = workload.map((w) => `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:13px"><span>${esc(w.name)}</span><span>${w.jobs} jobs \xB7 ${w.photos} photos</span></div><div class="bar"><div style="width:${Math.round(w.photos / maxPhotos * 100)}%"></div></div></div>`).join("");
  const upRows = upcoming.map((u) => `<tr><td>${esc(u.couple)}</td><td>${esc(u.event_type)}</td><td>${esc(u.event_date)}</td><td>${esc(u.due_date)}</td></tr>`).join("");
  return c.html(layout(user, "dashboard", "Dashboard", `
    <div class="cards">
      <div class="card"><div class="k">Events this week</div><div class="v">${eventsWeek.n}</div></div>
      <div class="card"><div class="k">Shoots today</div><div class="v">${shootsToday.n}</div></div>
      <div class="card"><div class="k">Albums overdue</div><div class="v red">${overdueAlbums.n}</div></div>
      <div class="card"><div class="k">Money outstanding</div><div class="v amber">${money(outstanding.s)}</div></div>
      <div class="card"><div class="k">Advance received</div><div class="v">${money(advance.s)}</div></div>
    </div>
    <div class="panel"><h3>Attendance \u2014 today (${today})</h3><p style="font-size:14px">${attStrip}</p><p><a href="/team">Mark attendance on the Team page \u2192</a></p></div>
    <div class="panel"><h3>Editor workload</h3>${bars || "No editors."}</div>
    <div class="panel"><h3>Upcoming deliveries</h3>
    <table><thead><tr><th>Event</th><th>Type</th><th>Event date</th><th>Album due</th></tr></thead><tbody>${upRows || '<tr><td colspan="4">Nothing upcoming.</td></tr>'}</tbody></table></div>`));
});
var STATUSES = ["Enquiry", "Booked", "Shot", "Editing", "Proofing", "Delivered", "Settled", "Cancelled"];
app.get("/bookings", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const warn = c.req.query("warn") || "";
  const didit = c.req.query("didit") || "";
  const [studio, events, pkgs, photographers, videographers, newIdem] = await Promise.all([
    getSetting(c, "studio_name", "Photo Studio Pipeline"),
    dbAll(c, `SELECT e.*, p.name AS pkg, t.name AS photographer FROM events e
      LEFT JOIN packages p ON p.id = e.package_id LEFT JOIN team t ON t.id = e.photographer_id ORDER BY e.event_date`),
    dbAll(c, "SELECT * FROM packages ORDER BY price"),
    dbAll(c, "SELECT * FROM team WHERE role = 'photographer'"),
    dbAll(c, "SELECT * FROM team WHERE role = 'videographer'"),
    idemToken(c, "booking:new")
  ]);
  const rows = events.map((e) => {
    const waText = `Assalam-o-Alaikum ${e.couple}! This is ${studio}. Your ${e.event_type} is on ${e.event_date} \u2014 package ${money(e.total)}, advance paid ${money(e.advance)}, balance due ${money(e.balance)}. Thank you!`;
    const cancelled = e.status === "Cancelled";
    return `<tr><td><b>${esc(e.couple)}</b><br><span style="color:#9a958c">${esc(e.phone || "")}</span></td>
    <td>${e.cnic ? fmtCnic(e.cnic) : '<span style="color:#9a958c">\u2014</span>'}</td>
    <td>${esc(e.event_type)}<br>${esc(e.event_date)}${e.event_time ? ` \xB7 ${esc(e.event_time)}` : ""}</td><td>${esc(e.pkg || "")}<br><span style="color:#9a958c">${esc(e.addons_note || "")}</span></td>
    <td>${money(e.total)}<br><span style="color:#9a958c">adv ${money(e.advance)} \xB7 bal ${money(e.balance)}</span></td>
    <td>${esc(e.photographer || "\u2014")}</td>
    <td><span class="badge b-${esc(e.status)}">${esc(e.status)}</span><br>
    <form method="POST" action="/bookings/${e.id}/status" style="margin-top:6px"><label style="font-size:11px;color:#9a958c">Status</label><select name="status" class="status-select" onchange="this.form.submit()">
    ${STATUSES.map((s) => `<option ${s === e.status ? "selected" : ""}>${s}</option>`).join("")}</select></form></td>
    <td>${diditBadge(e.didit_status)}${!cancelled && user.role === "owner" && (e.didit_status === "unverified" || e.didit_status === "rejected") ? ` <form class="inline-form" method="POST" action="/bookings/${e.id}/verify"><button class="btn-small amber" type="submit">Send verification link</button></form>` : ""}${e.didit_status === "pending" ? '<br><span style="color:#9a958c;font-size:12px">Link sent \u2014 awaiting client</span>' : ""}</td>
    <td><a class="btn-small" href="/bookings/${e.id}/edit">Edit</a> <a class="btn-small" href="/bookings/${e.id}/slip">Slip</a> ${waBtn(e.phone, waText, "WhatsApp")}${cancelled ? "" : ` <a class="btn-small" href="/bookings/${e.id}/reschedule">Reschedule</a> <form class="inline-form" method="POST" action="/bookings/${e.id}/cancel" onsubmit="return confirm('Cancel this event? It will be excluded from money and dashboard totals.')"><button class="btn-small danger" type="submit">Cancel</button></form>`} <form class="inline-form" method="POST" action="/bookings/${e.id}/delete" onsubmit="return confirm('Delete this event and all its shoots, editing jobs, albums, proofs, deliveries and costs?')"><button class="btn-small danger" type="submit">Delete</button></form></td></tr>`;
  }).join("");
  return c.html(layout(user, "bookings", "Bookings", `
    ${warn ? `<div class="alert">\u26A0 ${esc(warn)}</div>` : ""}
    ${didit === "not-connected" ? `<div class="alert">Didit is not connected yet \u2014 add the API key and workflow ID in Settings first.</div>` : ""}
    <p><button type="button" id="newEventBtn" onclick="var f=document.getElementById('newEventForm');var open=f.style.display==='none';f.style.display=open?'block':'none';this.textContent=open?'Hide form':'+ New Event';">+ New Event</button></p>
    <div class="panel" id="newEventForm" style="display:none;margin-bottom:18px"><h3>New booking</h3>
    <form method="POST" action="/bookings/new"><input type="hidden" name="_idem" value="${newIdem}"><div class="form-grid">
      <div><label>Couple names *</label><input name="couple" required></div>
      <div><label>Phone</label><input name="phone"></div>
      <div><label>CNIC *</label><input name="cnic" required placeholder="35202-1234567-1" inputmode="numeric"></div>
      <div><label>Event type *</label><select name="event_type"><option>Mehndi</option><option>Baraat</option><option>Walima</option></select></div>
      <div><label>Event date *</label><input name="event_date" type="date" required></div>
      <div><label>Event time *</label><input name="event_time" type="time" value="18:00" required></div>
      <div><label>Package *</label><select name="package_id">${pkgs.map((p) => `<option value="${p.id}">${esc(p.name)} \u2014 ${money(p.price)}</option>`).join("")}</select></div>
      <div><label>Add-ons total (Rs)</label><input name="addons_total" type="number" min="0" value="0"></div>
      <div><label>Advance received (Rs)</label><input name="advance" type="number" min="0" value="0"></div>
      <div><label>Photographer</label><select name="photographer_id"><option value="">\u2014</option>${photographers.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></div>
      <div><label>Videographer</label><select name="videographer_id"><option value="">\u2014</option>${videographers.map((t) => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select></div>
      <div><label>Venue</label><input name="venue"></div>
    </div><button type="submit">Create booking</button></form></div>
    <input class="search" data-search="#bk" placeholder="Search bookings...">
    <table id="bk"><thead><tr><th>Client</th><th>CNIC</th><th>ID check</th><th>Event</th><th>Package</th><th>Money</th><th>Photographer</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table>`));
});
app.post("/bookings/new", requireRole("owner", "manager"), async (c) => {
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ""), "booking:new");
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const couple = String(f.couple || "").trim();
  const eventType = String(f.event_type || "").trim();
  const eventDate = String(f.event_date || "").trim();
  const eventTime = String(f.event_time || "18:00").slice(0, 5) || "18:00";
  const packageId = Number(f.package_id);
  const addonsTotal = Math.max(0, Number(f.addons_total) || 0);
  const advance = Math.max(0, Number(f.advance) || 0);
  const cnic = normCnic(f.cnic);
  if (!couple || !eventType || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !packageId) {
    return c.text("Invalid booking: couple, event type, valid date and package are required.", 400);
  }
  if (!cnic) {
    return c.text("CNIC is required: enter the client\u2019s 13-digit CNIC (with or without dashes).", 400);
  }
  const pkg = await dbFirst(c, "SELECT * FROM packages WHERE id = ?", packageId);
  if (!pkg) return c.text("Unknown package.", 400);
  const total = pkg.price + addonsTotal;
  if (advance > total) return c.text("Advance cannot exceed the total.", 400);
  const balance = total - advance;
  const photographerId = f.photographer_id ? Number(f.photographer_id) : null;
  const videographerId = f.videographer_id ? Number(f.videographer_id) : null;
  const conf = await findConflicts(c, eventDate, photographerId, videographerId, 0);
  if (conf.blocks.length) return c.text("Cannot book: " + conf.blocks.join("; "), 400);
  const res = await dbRun(
    c,
    `INSERT INTO events (couple, phone, cnic, event_type, event_date, event_time, package_id, package_price, addons_total, addons_note, total, advance, balance, balance_due, status, photographer_id, videographer_id, venue)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, 0, 'Booked', ?, ?, ?)`,
    couple,
    String(f.phone || ""),
    cnic,
    eventType,
    eventDate,
    eventTime,
    packageId,
    pkg.price,
    addonsTotal,
    total,
    advance,
    balance,
    photographerId,
    videographerId,
    String(f.venue || "")
  );
  const eventId = res.meta.last_row_id;
  await dbRun(c, `INSERT INTO albums (event_id, spec, pages, design_status, revision_rounds, revision_charge, print_status, delivery_status, due_date)
    VALUES (?, '12x36', 30, 'Not started', 0, 0, 'Not started', 'Pending', ?)`, eventId, eventDate);
  await dbRun(c, "INSERT INTO proofs (event_id, share_code, status) VALUES (?, ?, ?)", eventId, String(1e3 + Math.floor(Math.random() * 9e3)), "Not sent");
  await dbRun(c, "INSERT INTO deliveries (event_id, balance_collected, preview_sla_weeks, album_sla_weeks) VALUES (?, 0, 4, 6)", eventId);
  if (photographerId) {
    await dbRun(
      c,
      `INSERT INTO shoots (event_id, shoot_date, venue, photographer_id, videographer_id, time, checklist, clash_resolved)
      VALUES (?, ?, ?, ?, ?, ?, '[{"item":"Camera body x2","done":false},{"item":"24-70mm lens","done":false},{"item":"85mm lens","done":false},{"item":"Lights + stands","done":false}]', 0)`,
      eventId,
      eventDate,
      String(f.venue || ""),
      photographerId,
      videographerId,
      eventTime
    );
  }
  const ev = { id: eventId, couple, phone: String(f.phone || ""), event_type: eventType, event_date: eventDate, event_time: eventTime, total, advance, balance, venue: String(f.venue || "") };
  await gcalCreate(c, ev);
  const warn = conf.warnings.length ? `?warn=${encodeURIComponent("Booking created, but note: " + conf.warnings.join("; "))}` : "";
  return c.redirect("/bookings" + warn, 302);
});
app.post("/bookings/:id/status", requireRole("owner", "manager"), async (c) => {
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  const f = await c.req.parseBody();
  const status = String(f.status || "");
  if (!STATUSES.includes(status)) return c.text("Invalid status.", 400);
  await dbRun(c, "UPDATE events SET status = ? WHERE id = ?", status, ev.id);
  if (status === "Cancelled") await gcalDelete(c, ev);
  return c.redirect("/bookings", 302);
});
app.post("/bookings/:id/cancel", requireRole("owner", "manager"), async (c) => {
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  if (ev.status === "Cancelled") return c.redirect("/bookings", 302);
  await dbRun(c, "UPDATE events SET status = 'Cancelled' WHERE id = ?", ev.id);
  await gcalDelete(c, ev);
  return c.redirect("/bookings", 302);
});
app.get("/bookings/:id/reschedule", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  if (ev.status === "Cancelled") return c.text("A cancelled event cannot be rescheduled. Change its status back first.", 400);
  return c.html(layout(user, "bookings", `Reschedule \u2014 ${ev.couple}`, `
    <div class="panel"><h3>Reschedule ${esc(ev.couple)} (${esc(ev.event_type)})</h3>
    <p style="font-size:14px">Current: <b>${esc(ev.event_date)}</b>${ev.event_time ? ` at ${esc(ev.event_time)}` : ""}</p>
    <form method="POST" action="/bookings/${ev.id}/reschedule"><div class="form-grid">
      <div><label>New date *</label><input name="event_date" type="date" required value="${esc(ev.event_date)}"></div>
      <div><label>New time *</label><input name="event_time" type="time" required value="${esc(ev.event_time || "18:00")}"></div>
    </div><button type="submit">Reschedule</button> <a href="/bookings" style="margin-left:10px">Cancel</a></form></div>`));
});
app.post("/bookings/:id/reschedule", requireRole("owner", "manager"), async (c) => {
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  if (ev.status === "Cancelled") return c.text("A cancelled event cannot be rescheduled.", 400);
  const f = await c.req.parseBody();
  const eventDate = String(f.event_date || "").trim();
  const eventTime = String(f.event_time || "18:00").slice(0, 5) || "18:00";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return c.text("A valid new date is required.", 400);
  const conf = await findConflicts(c, eventDate, ev.photographer_id, ev.videographer_id, ev.id);
  if (conf.blocks.length) return c.text("Cannot reschedule: " + conf.blocks.join("; "), 400);
  await dbRun(c, "UPDATE events SET event_date = ?, event_time = ? WHERE id = ?", eventDate, eventTime, ev.id);
  await dbRun(c, "UPDATE shoots SET shoot_date = ?, time = ? WHERE event_id = ? AND shoot_date = ?", eventDate, eventTime, ev.id, ev.event_date);
  await gcalUpdate(c, { ...ev, event_date: eventDate, event_time: eventTime });
  const warn = conf.warnings.length ? `?warn=${encodeURIComponent("Rescheduled, but note: " + conf.warnings.join("; "))}` : "";
  return c.redirect("/bookings" + warn, 302);
});
app.post("/bookings/:id/payment", requireRole("owner", "manager"), async (c) => {
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ""), "booking:payment");
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const amount = Math.floor(Number(f.amount) || 0);
  const ret = String(f.return || "/money");
  const safeRet = ret.startsWith("/delivery") ? "/delivery" : "/money";
  if (amount <= 0) return c.text("Enter a payment amount greater than 0.", 400);
  if (amount > ev.balance) return c.text(`Payment cannot exceed the balance due (${money(ev.balance)}).`, 400);
  const newAdvance = ev.advance + amount;
  const newBalance = ev.balance - amount;
  await dbRun(c, "UPDATE events SET advance = ?, balance = ?, balance_due = ? WHERE id = ?", newAdvance, newBalance, newBalance > 0 ? ev.balance_due : 0, ev.id);
  if (newBalance === 0) await dbRun(c, "UPDATE deliveries SET balance_collected = 1 WHERE event_id = ?", ev.id);
  return c.redirect(safeRet, 302);
});
app.get("/bookings/:id/edit", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  const [pkgs, photographers, videographers] = await Promise.all([
    dbAll(c, "SELECT * FROM packages ORDER BY price"),
    dbAll(c, "SELECT * FROM team WHERE role = 'photographer'"),
    dbAll(c, "SELECT * FROM team WHERE role = 'videographer'")
  ]);
  const typeOpts = ["Mehndi", "Baraat", "Walima"].map((t) => `<option ${t === ev.event_type ? "selected" : ""}>${t}</option>`).join("");
  return c.html(layout(user, "bookings", `Edit event \u2014 ${ev.couple}`, `
    <div class="panel"><h3>Edit booking</h3>
    <form method="POST" action="/bookings/${ev.id}/edit"><div class="form-grid">
      <div><label>Couple names *</label><input name="couple" required value="${esc(ev.couple)}"></div>
      <div><label>Phone</label><input name="phone" value="${esc(ev.phone || "")}"></div>
      <div><label>CNIC *</label><input name="cnic" required placeholder="35202-1234567-1" inputmode="numeric" value="${ev.cnic ? fmtCnic(ev.cnic) : ""}"></div>
      <div><label>Event type *</label><select name="event_type">${typeOpts}</select></div>
      <div><label>Event date *</label><input name="event_date" type="date" required value="${esc(ev.event_date)}"></div>
      <div><label>Event time *</label><input name="event_time" type="time" required value="${esc(ev.event_time || "18:00")}"></div>
      <div><label>Package *</label><select name="package_id">${pkgs.map((p) => `<option value="${p.id}" ${p.id === ev.package_id ? "selected" : ""}>${esc(p.name)} \u2014 ${money(p.price)}</option>`).join("")}</select></div>
      <div><label>Add-ons total (Rs)</label><input name="addons_total" type="number" min="0" value="${ev.addons_total}"></div>
      <div><label>Add-ons note</label><input name="addons_note" value="${esc(ev.addons_note || "")}"></div>
      <div><label>Advance received (Rs)</label><input name="advance" type="number" min="0" value="${ev.advance}"></div>
      <div><label>Status</label><select name="status">${STATUSES.map((s) => `<option ${s === ev.status ? "selected" : ""}>${s}</option>`).join("")}</select></div>
      <div><label>Photographer</label><select name="photographer_id"><option value="">\u2014</option>${photographers.map((t) => `<option value="${t.id}" ${t.id === ev.photographer_id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>
      <div><label>Videographer</label><select name="videographer_id"><option value="">\u2014</option>${videographers.map((t) => `<option value="${t.id}" ${t.id === ev.videographer_id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></div>
      <div><label>Venue</label><input name="venue" value="${esc(ev.venue || "")}"></div>
      <div><label>Notes</label><input name="notes" value="${esc(ev.notes || "")}"></div>
    </div><button type="submit">Save changes</button> <a href="/bookings" style="margin-left:10px">Cancel</a></form></div>`));
});
app.post("/bookings/:id/edit", requireRole("owner", "manager"), async (c) => {
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  const f = await c.req.parseBody();
  const couple = String(f.couple || "").trim();
  const eventType = String(f.event_type || "").trim();
  const eventDate = String(f.event_date || "").trim();
  const eventTime = String(f.event_time || "18:00").slice(0, 5) || "18:00";
  const packageId = Number(f.package_id);
  const addonsTotal = Math.max(0, Number(f.addons_total) || 0);
  const advance = Math.max(0, Number(f.advance) || 0);
  const status = String(f.status || "");
  const cnic = normCnic(f.cnic);
  if (!couple || !eventType || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || !packageId || !STATUSES.includes(status)) {
    return c.text("Invalid booking: couple, event type, valid date, package and status are required.", 400);
  }
  if (!cnic) {
    return c.text("CNIC is required: enter the client\u2019s 13-digit CNIC (with or without dashes).", 400);
  }
  const pkg = await dbFirst(c, "SELECT * FROM packages WHERE id = ?", packageId);
  if (!pkg) return c.text("Unknown package.", 400);
  const total = pkg.price + addonsTotal;
  if (advance > total) return c.text("Advance cannot exceed the total.", 400);
  const balance = total - advance;
  const balanceDue = balance <= 0 ? 0 : ev.balance_due;
  const photographerId = f.photographer_id ? Number(f.photographer_id) : null;
  const videographerId = f.videographer_id ? Number(f.videographer_id) : null;
  const conf = await findConflicts(c, eventDate, photographerId, videographerId, ev.id);
  if (conf.blocks.length) return c.text("Cannot save: " + conf.blocks.join("; "), 400);
  await dbRun(
    c,
    `UPDATE events SET couple = ?, phone = ?, cnic = ?, event_type = ?, event_date = ?, event_time = ?, package_id = ?, package_price = ?, addons_total = ?, addons_note = ?, total = ?, advance = ?, balance = ?, balance_due = ?, status = ?, photographer_id = ?, videographer_id = ?, venue = ?, notes = ? WHERE id = ?`,
    couple,
    String(f.phone || ""),
    cnic,
    eventType,
    eventDate,
    eventTime,
    packageId,
    pkg.price,
    addonsTotal,
    String(f.addons_note || ""),
    total,
    advance,
    balance,
    balanceDue,
    status,
    photographerId,
    videographerId,
    String(f.venue || ""),
    String(f.notes || ""),
    ev.id
  );
  if (eventDate !== ev.event_date || eventTime !== (ev.event_time || "18:00")) {
    await dbRun(c, "UPDATE shoots SET shoot_date = ?, time = ? WHERE event_id = ? AND shoot_date = ?", eventDate, eventTime, ev.id, ev.event_date);
  }
  const updated = { ...ev, couple, phone: String(f.phone || ""), event_type: eventType, event_date: eventDate, event_time: eventTime, total, advance, balance, venue: String(f.venue || ""), status };
  if (status === "Cancelled") await gcalDelete(c, ev);
  else await gcalUpdate(c, updated);
  const warn = conf.warnings.length ? `?warn=${encodeURIComponent("Saved, but note: " + conf.warnings.join("; "))}` : "";
  return c.redirect("/bookings" + warn, 302);
});
app.post("/bookings/:id/delete", requireRole("owner"), async (c) => {
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  const id = ev.id;
  await dbRun(c, "DELETE FROM shoots WHERE event_id = ?", id);
  await dbRun(c, "DELETE FROM editing_jobs WHERE event_id = ?", id);
  await dbRun(c, "DELETE FROM albums WHERE event_id = ?", id);
  await dbRun(c, "DELETE FROM proofs WHERE event_id = ?", id);
  await dbRun(c, "DELETE FROM deliveries WHERE event_id = ?", id);
  await dbRun(c, "DELETE FROM costs WHERE event_id = ?", id);
  await dbRun(c, "DELETE FROM expenses WHERE event_id = ?", id);
  await dbRun(c, "DELETE FROM events WHERE id = ?", id);
  return c.redirect("/bookings", 302);
});
app.post("/bookings/:id/verify", requireRole("owner"), async (c) => {
  const user = c.get("user");
  const ev = await dbFirst(c, "SELECT * FROM events WHERE id = ?", c.req.param("id"));
  if (!ev) return c.text("Not found", 404);
  if (ev.status === "Cancelled") return c.redirect("/bookings", 302);
  const cfg = await diditConfig(c);
  if (!cfg.apiKey || !cfg.workflowId) return c.redirect("/bookings?didit=not-connected", 302);
  if (ev.didit_status === "pending" && ev.didit_session_url) {
    return c.html(layout(user, "bookings", "Verification link", `
      <div class="panel"><h3>Verification link \u2014 ${esc(ev.couple)}</h3>
      <p>A verification link is already open for this booking (status: pending). Share the same link again:</p>
      <p><input style="width:100%" readonly value="${esc(ev.didit_session_url)}" onclick="this.select()"></p>
      <p><a class="btn-small" href="/bookings">Back to bookings</a> ${ev.phone ? waBtn(ev.phone, `Assalam-o-Alaikum ${ev.couple}! Please verify your ID for your booking here: ${ev.didit_session_url}`, "Send on WhatsApp") : ""}</p></div>`));
  }
  const res = await diditCreateSession(c, ev);
  if (!res.ok) {
    const why = res.reason === "api-error" ? res.detail || "Didit API error" : res.reason === "not-connected" ? "Didit is not connected (add the API key and workflow ID in Settings)." : "Network error \u2014 please try again.";
    return c.html(layout(user, "bookings", "Verification link", `
      <div class="panel"><h3>Verification link \u2014 ${esc(ev.couple)}</h3>
      <div class="alert">Didit could not create the verification session: ${esc(why)}</div>
      <p style="color:#9a958c;font-size:13px">Note: the Didit account balance is currently $0, so live checks are paused until the account is topped up. Sandbox testing is free.</p>
      <p><a class="btn-small" href="/bookings">Back to bookings</a></p></div>`));
  }
  await dbRun(c, "UPDATE events SET didit_status = 'pending', didit_session_id = ?, didit_session_url = ? WHERE id = ?", res.session_id, res.url, ev.id);
  return c.html(layout(user, "bookings", "Verification link", `
    <div class="panel"><h3>Verification link \u2014 ${esc(ev.couple)}</h3>
    <p>Share this link with the client (SMS / WhatsApp). They verify their NIC (both sides) + a face match in Didit; the booking's status updates automatically when they finish.</p>
    <p><input style="width:100%" readonly value="${esc(res.url)}" onclick="this.select()"></p>
    <p><a class="btn-small" href="/bookings">Back to bookings</a> ${ev.phone ? waBtn(ev.phone, `Assalam-o-Alaikum ${ev.couple}! Please verify your ID for your booking here: ${res.url}`, "Send on WhatsApp") : ""}</p></div>`));
});
app.get("/bookings/:id/slip", requireRole("owner", "manager"), async (c) => {
  const ev = await dbFirst(c, `SELECT e.*, p.name AS pkg FROM events e LEFT JOIN packages p ON p.id = e.package_id WHERE e.id = ?`, c.req.param("id"));
  if (!ev) return c.text("Event not found", 404);
  const studio = await getSetting(c, "studio_name", "Photo Studio Pipeline");
  const phone = await getSetting(c, "studio_phone", "");
  const paymentMethods = await getSetting(c, "payment_methods", "Cash, Bank transfer, JazzCash");
  return c.html(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Booking slip - ${esc(ev.couple)}</title><style>
body{margin:0;font-family:Segoe UI,system-ui,Arial,sans-serif;background:#f5f5f5;color:#111;padding:24px}
.slip{max-width:560px;margin:0 auto;background:#fff;border:1px solid #ddd;border-radius:8px;padding:28px}
h1{font-size:20px;margin:0 0 4px}.studio{font-size:13px;color:#555;margin-bottom:16px}
h2{font-size:15px;margin:18px 0 6px;border-top:1px solid #eee;padding-top:14px}
table{width:100%;border-collapse:collapse;margin:10px 0;font-size:14px}
td{padding:8px 0;border-top:1px solid #eee;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}
.total td{font-weight:700;border-top:2px solid #111}
.meta{font-size:14px;line-height:1.7}
button{background:#f5a623;color:#1d2024;border:0;border-radius:6px;padding:10px 18px;font-size:14px;font-weight:700;cursor:pointer}
a{color:#b97d0e}
@media print{body{background:#fff;padding:0}.slip{border:0;padding:0}.no-print{display:none}}
</style></head><body><div class="slip">
<h1>${esc(studio)}</h1><div class="studio">${esc(phone)} \xB7 Booking Receipt</div>
<div class="meta"><b>${esc(ev.couple)}</b><br>${esc(ev.event_type)} \xB7 ${esc(ev.event_date)}${ev.event_time ? ` at ${esc(ev.event_time)}` : ""}${ev.venue ? `<br>${esc(ev.venue)}` : ""}${ev.phone ? `<br>${esc(ev.phone)}` : ""}${ev.cnic ? `<br>CNIC: ${fmtCnic(ev.cnic)}` : ""}</div>
<h2>Charges</h2>
<table>
<tr><td>Package \u2014 ${esc(ev.pkg || "")}</td><td>${money(ev.package_price)}</td></tr>
<tr><td>Add-ons${ev.addons_note ? ` (${esc(ev.addons_note)})` : ""}</td><td>${money(ev.addons_total)}</td></tr>
<tr class="total"><td>Total</td><td>${money(ev.total)}</td></tr>
<tr><td>Advance paid</td><td>${money(ev.advance)}</td></tr>
<tr class="total"><td>Balance due</td><td>${money(ev.balance)}</td></tr>
</table>
<div class="meta">Status: <b>${esc(ev.status)}</b><br>ID verification: <b>${ev.didit_status === "verified" ? "Verified" : ev.didit_status === "pending" ? "Pending" : ev.didit_status === "rejected" ? "Rejected" : "Not verified"}</b><br>Payment methods: ${esc(paymentMethods)}</div>
<p class="no-print" style="margin-top:20px"><button onclick="window.print()">Print slip</button> &nbsp;<a href="/bookings">Back to bookings</a></p>
<p style="font-size:13px;color:#555">Thank you for choosing ${esc(studio)}!</p>
</div></body></html>`);
});
app.get("/packages", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const pkgs = await dbAll(c, "SELECT * FROM packages ORDER BY price");
  const addons = await dbAll(c, "SELECT * FROM addons ORDER BY price");
  const pkgRows = pkgs.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${money(p.price)}</td><td>${p.days} day(s)</td><td>${esc(p.description || "")}</td></tr>`).join("");
  const adRows = addons.map((a) => `<tr><td>${esc(a.name)}</td><td>${money(a.price)}</td></tr>`).join("");
  return c.html(layout(user, "packages", "Packages & Pricing", `
    <div class="panel"><h3>Packages</h3><table><thead><tr><th>Name</th><th>Price</th><th>Days</th><th>Includes</th></tr></thead><tbody>${pkgRows}</tbody></table></div>
    <div class="panel"><h3>Add-ons</h3><table><thead><tr><th>Add-on</th><th>Rate</th></tr></thead><tbody>${adRows}</tbody></table></div>
    <p style="color:#9a958c;font-size:13px">Package price auto-fills the booking total; add-ons add on top. Edit packages from Settings.</p>`));
});
var TEAM_ROLES = ["photographer", "videographer", "editor", "assistant"];
var ATT_STATUSES = ["Present", "Absent", "Leave"];
var MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function shortDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS_SHORT[(m || 1) - 1]}`;
}
app.get("/team", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const today = todayISO();
  const month = today.slice(0, 7);
  const weekAgo = new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10);
  const [team, attAll, newIdem] = await Promise.all([
    dbAll(c, "SELECT * FROM team ORDER BY role, name"),
    dbAll(c, "SELECT team_member_id, date, status FROM attendance WHERE date >= ? OR substr(date, 1, 7) = ? ORDER BY date DESC", weekAgo, month),
    idemToken(c, "team:new")
  ]);
  const [edJobs, phShoots, vdShoots] = await Promise.all([
    dbAll(c, "SELECT editor_id, COUNT(*) n, COALESCE(SUM(photo_count),0) p FROM editing_jobs WHERE stage != 'Ready for review' GROUP BY editor_id"),
    dbAll(c, "SELECT photographer_id, COUNT(*) n FROM shoots WHERE photographer_id IS NOT NULL AND shoot_date >= ? GROUP BY photographer_id", today),
    dbAll(c, "SELECT videographer_id, COUNT(*) n FROM shoots WHERE videographer_id IS NOT NULL AND shoot_date >= ? GROUP BY videographer_id", today)
  ]);
  const edMap = new Map(edJobs.map((j) => [j.editor_id, j]));
  const phMap = new Map(phShoots.map((s) => [s.photographer_id, s.n]));
  const vdMap = new Map(vdShoots.map((s) => [s.videographer_id, s.n]));
  const rows = team.map((t) => {
    let load = "";
    if (t.role === "editor") {
      const j = edMap.get(t.id);
      load = j ? `${j.n} active jobs \xB7 ${j.p} photos` : "No active jobs";
    } else if (t.role === "photographer") {
      load = `${phMap.get(t.id) || 0} upcoming shoots`;
    } else if (t.role === "videographer") {
      load = `${vdMap.get(t.id) || 0} upcoming shoots`;
    } else {
      load = "\u2014";
    }
    const waText = `Assalam-o-Alaikum ${t.name}! This is Photo Studio Pipeline.`;
    const delBtn = user.role === "owner" ? ` <form class="inline-form" method="POST" action="/team/${t.id}/delete" onsubmit="return confirm('Delete ${esc(t.name)} from the team?')"><button class="btn-small danger" type="submit">Delete</button></form>` : "";
    return `<tr><td><b>${esc(t.name)}</b></td><td>${esc(t.role)}</td><td>${esc(t.phone || "")}</td><td>${money(t.day_rate)}/day</td><td>${esc(t.skills || "")}</td><td>${load}</td><td><a class="btn-small" href="/team/${t.id}/edit">Edit</a> ${waBtn(t.phone, waText, "WhatsApp")}${delBtn}</td></tr>`;
  });
  const attByMember = /* @__PURE__ */ new Map();
  for (const a of attAll) {
    if (!attByMember.has(a.team_member_id)) attByMember.set(a.team_member_id, []);
    attByMember.get(a.team_member_id).push(a);
  }
  const attRows = await Promise.all(team.map(async (t) => {
    const mine = attByMember.get(t.id) || [];
    const todayRow = mine.find((a) => a.date === today);
    const monthCount = mine.filter((a) => a.status === "Present" && a.date.slice(0, 7) === month).length;
    const history = mine.filter((a) => a.date >= weekAgo);
    const hist = history.map((h) => `${shortDate(h.date)}: ${h.status}`).join(" \xB7 ") || "No records";
    const todayBadge = todayRow ? `<span class="att att-${esc(todayRow.status)}">${esc(todayRow.status)}</span>` : '<span style="color:#9a958c">Not marked</span>';
    const buttons = (await Promise.all(ATT_STATUSES.map(async (s) => {
      const tok = await idemToken(c, "attendance:owner");
      return `<form class="inline-form" method="POST" action="/team/${t.id}/attendance"><input type="hidden" name="_idem" value="${tok}"><input type="hidden" name="date" value="${today}"><input type="hidden" name="status" value="${s}"><button class="btn-small${todayRow && todayRow.status === s ? " amber" : ""}" type="submit">${s}</button></form>`;
    }))).join(" ");
    return `<tr><td><b>${esc(t.name)}</b></td><td>${todayBadge}</td><td>${buttons}</td><td>Present this month: <b>${monthCount}</b></td><td style="font-size:13px">${esc(hist)}</td></tr>`;
  }));
  return c.html(layout(user, "team", "Team", `
    <div class="panel"><h3>Attendance \u2014 today (${today})</h3>
    <table><thead><tr><th>Member</th><th>Today</th><th>Mark</th><th>Present this month</th><th>Last 7 days</th></tr></thead><tbody>${attRows.join("")}</tbody></table></div>
    <input class="search" data-search="#tm" placeholder="Search team...">
    <table id="tm"><thead><tr><th>Name</th><th>Role</th><th>Phone</th><th>Day rate</th><th>Skills</th><th>Current load</th><th>Actions</th></tr></thead><tbody>${rows.join("")}</tbody></table>
    <div class="panel"><h3>Add team member</h3>
    <form method="POST" action="/team/new"><input type="hidden" name="_idem" value="${newIdem}"><div class="form-grid">
      <div><label>Name *</label><input name="name" required></div>
      <div><label>Phone</label><input name="phone"></div>
      <div><label>Role *</label><select name="role">${TEAM_ROLES.map((r) => `<option value="${r}">${r[0].toUpperCase() + r.slice(1)}</option>`).join("")}</select></div>
      <div><label>Day rate (Rs) *</label><input name="day_rate" type="number" min="0" required></div>
      <div><label>Skills</label><input name="skills"></div>
    </div><button type="submit">Add member</button></form></div>`));
});
app.post("/team/new", requireRole("owner", "manager"), async (c) => {
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ""), "team:new");
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const name = String(f.name || "").trim();
  const role = String(f.role || "").trim().toLowerCase();
  const dayRate = Number(f.day_rate);
  if (!name || !TEAM_ROLES.includes(role) || !Number.isFinite(dayRate) || dayRate < 0) {
    return c.text("Invalid member: name, a valid role and a day rate of 0 or more are required.", 400);
  }
  await dbRun(
    c,
    "INSERT INTO team (name, phone, role, day_rate, skills) VALUES (?, ?, ?, ?, ?)",
    name,
    String(f.phone || ""),
    role,
    Math.floor(dayRate),
    String(f.skills || "")
  );
  return c.redirect("/team", 302);
});
app.get("/team/:id/edit", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const t = await dbFirst(c, "SELECT * FROM team WHERE id = ?", c.req.param("id"));
  if (!t) return c.text("Member not found", 404);
  return c.html(layout(user, "team", `Edit member \u2014 ${t.name}`, `
    <div class="panel"><h3>Edit team member</h3>
    <form method="POST" action="/team/${t.id}/edit"><div class="form-grid">
      <div><label>Name *</label><input name="name" required value="${esc(t.name)}"></div>
      <div><label>Phone</label><input name="phone" value="${esc(t.phone || "")}"></div>
      <div><label>Role *</label><select name="role">${TEAM_ROLES.map((r) => `<option value="${r}" ${r === t.role ? "selected" : ""}>${r[0].toUpperCase() + r.slice(1)}</option>`).join("")}</select></div>
      <div><label>Day rate (Rs) *</label><input name="day_rate" type="number" min="0" required value="${t.day_rate}"></div>
      <div><label>Skills</label><input name="skills" value="${esc(t.skills || "")}"></div>
    </div><button type="submit">Save changes</button> <a href="/team" style="margin-left:10px">Cancel</a></form></div>`));
});
app.post("/team/:id/edit", requireRole("owner", "manager"), async (c) => {
  const t = await dbFirst(c, "SELECT * FROM team WHERE id = ?", c.req.param("id"));
  if (!t) return c.text("Member not found", 404);
  const f = await c.req.parseBody();
  const name = String(f.name || "").trim();
  const role = String(f.role || "").trim().toLowerCase();
  const dayRate = Number(f.day_rate);
  if (!name || !TEAM_ROLES.includes(role) || !Number.isFinite(dayRate) || dayRate < 0) {
    return c.text("Invalid member: name, a valid role and a day rate of 0 or more are required.", 400);
  }
  await dbRun(
    c,
    "UPDATE team SET name = ?, phone = ?, role = ?, day_rate = ?, skills = ? WHERE id = ?",
    name,
    String(f.phone || ""),
    role,
    Math.floor(dayRate),
    String(f.skills || ""),
    t.id
  );
  return c.redirect("/team", 302);
});
app.post("/team/:id/delete", requireRole("owner"), async (c) => {
  const user = c.get("user");
  const t = await dbFirst(c, "SELECT * FROM team WHERE id = ?", c.req.param("id"));
  if (!t) return c.text("Member not found", 404);
  const jobs = await dbFirst(c, "SELECT COUNT(*) n FROM editing_jobs WHERE editor_id = ?", t.id);
  const shoots = await dbFirst(c, "SELECT COUNT(*) n FROM shoots WHERE photographer_id = ? OR videographer_id = ?", t.id, t.id);
  const login = await dbFirst(c, "SELECT COUNT(*) n FROM users WHERE team_member_id = ?", t.id);
  const reasons = [];
  if (jobs.n > 0) reasons.push(`${jobs.n} assigned editing job(s)`);
  if (shoots.n > 0) reasons.push(`${shoots.n} assigned shoot(s)`);
  if (login.n > 0) reasons.push("a login account is linked to this member");
  if (reasons.length > 0) {
    return c.html(layout(
      user,
      "team",
      "Cannot delete member",
      `<div class="alert">Cannot delete <b>${esc(t.name)}</b>: ${esc(reasons.join(", "))}. Reassign or finish that work first, then delete.</div><p><a href="/team">Back to team</a></p>`
    ), 400);
  }
  await dbRun(c, "DELETE FROM attendance WHERE team_member_id = ?", t.id);
  await dbRun(c, "DELETE FROM team WHERE id = ?", t.id);
  return c.redirect("/team", 302);
});
app.post("/team/:id/attendance", requireRole("owner", "manager"), async (c) => {
  const t = await dbFirst(c, "SELECT * FROM team WHERE id = ?", c.req.param("id"));
  if (!t) return c.text("Member not found", 404);
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ""), "attendance:owner");
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const date = String(f.date || "") || todayISO();
  const status = String(f.status || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !ATT_STATUSES.includes(status)) {
    return c.text("Invalid attendance: a valid date and Present, Absent or Leave are required.", 400);
  }
  await dbRun(
    c,
    `INSERT INTO attendance (team_member_id, date, status, note) VALUES (?, ?, ?, ?)
    ON CONFLICT(team_member_id, date) DO UPDATE SET status = excluded.status, note = excluded.note`,
    t.id,
    date,
    status,
    String(f.note || "")
  );
  return c.redirect("/team", 302);
});
app.post("/attendance/self", requireRole("editor", "photographer"), async (c) => {
  const user = c.get("user");
  if (!user.team_member_id) return c.text("No team member is linked to this login.", 400);
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ""), "attendance:self");
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const status = String(f.status || "");
  if (!ATT_STATUSES.includes(status)) return c.text("Invalid attendance status.", 400);
  await dbRun(
    c,
    `INSERT INTO attendance (team_member_id, date, status, note) VALUES (?, ?, ?, '')
    ON CONFLICT(team_member_id, date) DO UPDATE SET status = excluded.status`,
    user.team_member_id,
    todayISO(),
    status
  );
  return c.redirect("/dashboard", 302);
});
app.get("/calendar", requireRole("owner", "manager", "photographer"), async (c) => {
  const user = c.get("user");
  const scoped = user.role === "photographer";
  const shoots = scoped ? await dbAll(c, `SELECT s.*, e.couple, e.event_type FROM shoots s JOIN events e ON e.id = s.event_id WHERE s.photographer_id = ? AND e.status != 'Cancelled' ORDER BY s.shoot_date`, user.team_member_id) : await dbAll(c, `SELECT s.*, e.couple, e.event_type, t.name AS photographer FROM shoots s JOIN events e ON e.id = s.event_id LEFT JOIN team t ON t.id = s.photographer_id WHERE e.status != 'Cancelled' ORDER BY s.shoot_date`);
  const clashKeys = /* @__PURE__ */ new Set();
  if (!scoped) {
    const seen = /* @__PURE__ */ new Map();
    for (const s of shoots) {
      const key = `${s.photographer_id}|${s.shoot_date}`;
      if (seen.has(key) && seen.get(key) !== (s.venue || "")) clashKeys.add(s.id);
      else seen.set(key, s.venue || "");
    }
  }
  const rows = shoots.map((s) => {
    const list = JSON.parse(s.checklist || "[]");
    const checks = list.map((it, i) => `<label style="display:block;font-size:13px"><input type="checkbox" ${it.done ? "checked" : ""} onchange="toggleCheck(${s.id},${i},this.checked)"> ${esc(it.item)}</label>`).join("");
    const clash = clashKeys.has(s.id) ? '<div class="red">CLASH: same photographer, two venues this day</div>' : s.clash_resolved ? '<div class="green">Clash resolved</div>' : "";
    return `<tr><td>${esc(s.shoot_date)}<br>${esc(s.time || "")}</td><td><b>${esc(s.couple)}</b> \u2014 ${esc(s.event_type)}</td><td>${esc(s.venue || "")}</td><td>${scoped ? "" : esc(s.photographer || "\u2014")}</td><td>${checks}${clash}${s.notes ? `<div style="font-size:12px;color:#9a958c">${esc(s.notes)}</div>` : ""}</td></tr>`;
  }).join("");
  return c.html(layout(user, "calendar", "Shoot Calendar", `
    ${scoped ? '<p style="color:#9a958c;font-size:13px">Your shoots only \u2014 date, venue and checklist.</p>' : ""}
    <input class="search" data-search="#cal" placeholder="Search shoots...">
    <table id="cal"><thead><tr><th>Date \xB7 Time</th><th>Event</th><th>Venue</th>${scoped ? "" : "<th>Photographer</th>"}<th>Equipment checklist</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No shoots.</td></tr>'}</tbody></table>
    <script>
    async function toggleCheck(shootId, idx, done){
      await fetch('/calendar/checklist/'+shootId, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({index: idx, done: done})});
    }
    <\/script>`));
});
app.post("/calendar/checklist/:id", requireRole("owner", "manager", "photographer"), async (c) => {
  const user = c.get("user");
  const shoot = await dbFirst(c, "SELECT * FROM shoots WHERE id = ?", c.req.param("id"));
  if (!shoot) return c.text("Shoot not found", 404);
  if (user.role === "photographer" && shoot.photographer_id !== user.team_member_id) {
    return c.text("Not your shoot", 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const list = JSON.parse(shoot.checklist || "[]");
  const idx = Number(body.index);
  if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) return c.text("Bad item", 400);
  list[idx].done = !!body.done;
  await dbRun(c, "UPDATE shoots SET checklist = ? WHERE id = ?", JSON.stringify(list), shoot.id);
  return c.json({ ok: true });
});
var STAGES = ["Unedited", "Editing", "Colour grade", "Ready for review"];
app.get("/editing", requireRole("owner", "manager", "editor"), async (c) => {
  const user = c.get("user");
  const today = todayISO();
  const scoped = user.role === "editor";
  const jobs = scoped ? await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date FROM editing_jobs j JOIN events e ON e.id = j.event_id WHERE j.editor_id = ? ORDER BY j.due_date`, user.team_member_id) : await dbAll(c, `SELECT j.*, e.couple, e.event_type, e.event_date, t.name AS editor FROM editing_jobs j JOIN events e ON e.id = j.event_id LEFT JOIN team t ON t.id = j.editor_id ORDER BY j.due_date`);
  const rows = jobs.map((j) => {
    const overdue = j.due_date < today && j.stage !== "Ready for review";
    return `<tr><td><b>${esc(j.couple)}</b><br>${esc(j.event_type)} \xB7 ${esc(j.event_date)}</td>
    <td>${scoped ? "" : esc(j.editor || "\u2014")}</td><td>${j.photo_count}</td>
    <td><form method="POST" action="/editing/${j.id}/stage"><select name="stage" onchange="this.form.submit()">
    ${STAGES.map((s) => `<option ${s === j.stage ? "selected" : ""}>${s}</option>`).join("")}</select></form></td>
    <td class="${overdue ? "red" : ""}">${esc(j.due_date)}${overdue ? " OVERDUE" : ""}</td></tr>`;
  }).join("");
  const wl = scoped ? "" : await (async () => {
    const w = await dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos FROM team t
      LEFT JOIN editing_jobs j ON j.editor_id = t.id AND j.stage != 'Ready for review' WHERE t.role='editor' GROUP BY t.id`);
    return `<div class="panel"><h3>Editor workload</h3>${w.map((x) => `<div style="font-size:14px;margin:4px 0">${esc(x.name)} \u2014 ${x.jobs} jobs \xB7 ${x.photos} photos</div>`).join("")}</div>`;
  })();
  return c.html(layout(user, "editing", "Editing Queue", `
    ${scoped ? '<p style="color:#9a958c;font-size:13px">Your assigned jobs only. No money figures here.</p>' : wl}
    <input class="search" data-search="#ed" placeholder="Search jobs...">
    <table id="ed"><thead><tr><th>Event</th>${scoped ? "" : "<th>Editor</th>"}<th>Photos</th><th>Stage</th><th>Due</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No jobs.</td></tr>'}</tbody></table>`));
});
app.post("/editing/:id/stage", requireRole("owner", "manager", "editor"), async (c) => {
  const user = c.get("user");
  const job = await dbFirst(c, "SELECT * FROM editing_jobs WHERE id = ?", c.req.param("id"));
  if (!job) return c.text("Job not found", 404);
  if (user.role === "editor" && job.editor_id !== user.team_member_id) {
    return c.text("Not your job", 403);
  }
  const f = await c.req.parseBody();
  const stage = String(f.stage || "");
  if (!STAGES.includes(stage)) return c.text("Invalid stage.", 400);
  await dbRun(c, "UPDATE editing_jobs SET stage = ?, updated_at = ? WHERE id = ?", stage, todayISO(), job.id);
  return c.redirect("/editing", 302);
});
app.get("/albums", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const today = todayISO();
  const albums = await dbAll(c, `SELECT a.*, e.couple, e.event_type FROM albums a JOIN events e ON e.id = a.event_id ORDER BY a.due_date`);
  const freeRounds = Number(await getSetting(c, "free_revision_rounds", "2"));
  const rows = albums.map((a) => {
    const overdue = a.due_date < today && a.delivery_status !== "Delivered";
    const collectedBtn = a.delivery_status === "Delivered" ? '<span class="green">Collected</span>' : `<form class="inline-form" method="POST" action="/albums/${a.id}/collected" onsubmit="return confirm('Mark this album as collected by the client?')"><button class="btn-small" type="submit">Mark album collected</button></form>`;
    return `<tr><td><b>${esc(a.couple)}</b><br>${esc(a.event_type)}</td><td>${esc(a.spec)} \xB7 ${a.pages} pages</td>
    <td>${esc(a.design_status)}<br><span style="color:#9a958c">proof ${esc(a.proof_sent_date || "not sent")}</span></td>
    <td>${a.revision_rounds} rounds (${freeRounds} free)${a.revision_charge > 0 ? `<br><span class="red">Extra charge ${money(a.revision_charge)}</span>` : ""}</td>
    <td>${esc(a.print_status)}</td><td>${esc(a.delivery_status)}</td>
    <td class="${overdue ? "red" : ""}">${esc(a.due_date)}${overdue ? " OVERDUE" : ""}</td>
    <td>${collectedBtn}</td></tr>`;
  }).join("");
  return c.html(layout(user, "albums", "Album Pipeline", `
    <input class="search" data-search="#al" placeholder="Search albums...">
    <table id="al"><thead><tr><th>Event</th><th>Album spec</th><th>Design</th><th>Revisions</th><th>Print</th><th>Delivery</th><th>Due</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table>
    <p style="color:#9a958c;font-size:13px">Revision policy: ${freeRounds} rounds free, then ${money(await getSetting(c, "extra_revision_charge", "2000"))} per extra round.</p>`));
});
app.post("/albums/:id/collected", requireRole("owner", "manager"), async (c) => {
  const a = await dbFirst(c, "SELECT * FROM albums WHERE id = ?", c.req.param("id"));
  if (!a) return c.text("Album not found", 404);
  await dbRun(c, "UPDATE albums SET delivery_status = 'Delivered' WHERE id = ?", a.id);
  await dbRun(c, "UPDATE deliveries SET album_handover_date = COALESCE(album_handover_date, ?) WHERE event_id = ?", todayISO(), a.event_id);
  return c.redirect("/albums", 302);
});
app.get("/proofing", requireRole("owner", "manager", "editor"), async (c) => {
  const user = c.get("user");
  const scoped = user.role === "editor";
  const proofs = scoped ? await dbAll(c, `SELECT p.*, e.couple, e.event_type FROM proofs p JOIN events e ON e.id = p.event_id
      WHERE e.id IN (SELECT event_id FROM editing_jobs WHERE editor_id = ?) ORDER BY e.event_date`, user.team_member_id) : await dbAll(c, `SELECT p.*, e.couple, e.event_type FROM proofs p JOIN events e ON e.id = p.event_id ORDER BY e.event_date`);
  const rows = proofs.map((p) => `<tr><td><b>${esc(p.couple)}</b><br>${esc(p.event_type)}</td>
    <td><span class="badge b-${p.status === "Approved" ? "Settled" : p.status === "Awaiting client" ? "Proofing" : "Enquiry"}">${esc(p.status)}</span></td>
    <td><code>/proof/${p.event_id}</code><br>Code: <b>${esc(p.share_code)}</b></td>
    <td>${esc(p.selections || "\u2014")}</td><td>${esc(p.revision_notes || "\u2014")}</td></tr>`).join("");
  return c.html(layout(user, "proofing", "Client Proofing", `
    ${scoped ? '<p style="color:#9a958c;font-size:13px">Proofing status of your assigned jobs only.</p>' : ""}
    <input class="search" data-search="#pr" placeholder="Search proofs...">
    <table id="pr"><thead><tr><th>Event</th><th>Status</th><th>Share link + code</th><th>Client selections</th><th>Revision notes</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No proofs.</td></tr>'}</tbody></table>`));
});
app.get("/delivery", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const today = todayISO();
  const rows = await dbAll(c, `SELECT d.*, e.id AS event_id, e.couple, e.event_type, e.event_date, e.status, e.balance, a.due_date AS album_due, a.id AS album_id, a.delivery_status AS album_status
    FROM deliveries d JOIN events e ON e.id = d.event_id LEFT JOIN albums a ON a.event_id = e.id ORDER BY e.event_date`);
  const body = (await Promise.all(rows.map(async (d) => {
    const previewDue = new Date(new Date(d.event_date).getTime() + d.preview_sla_weeks * 7 * 864e5).toISOString().slice(0, 10);
    const previewLate = !d.soft_copy_date && previewDue < today && d.status !== "Booked";
    const albumLate = !d.album_handover_date && d.album_due && d.album_due < today;
    const payTok = await idemToken(c, "booking:payment");
    const albumAction = d.album_handover_date ? `<span class="green">Collected</span>` : `<form class="inline-form" method="POST" action="/albums/${d.album_id}/collected" onsubmit="return confirm('Mark this album as collected by the client?')"><button class="btn-small" type="submit">Mark album collected</button></form>`;
    const payAction = d.balance_collected ? '<span class="green">Collected</span>' : d.balance > 0 ? `<form class="inline-form" method="POST" action="/bookings/${d.event_id}/payment"><input type="hidden" name="_idem" value="${payTok}"><input type="hidden" name="return" value="/delivery"><input name="amount" type="number" min="1" max="${d.balance}" placeholder="Rs" style="width:90px" required> <button class="btn-small" type="submit">Record balance payment</button></form><div style="font-size:12px;color:#9a958c">Balance due: ${money(d.balance)}</div>` : "No balance";
    return `<tr><td><b>${esc(d.couple)}</b><br>${esc(d.event_type)} \xB7 ${esc(d.event_date)}</td>
    <td>${d.soft_copy_method ? `${esc(d.soft_copy_method)}<br>${esc(d.soft_copy_date || "")}` : `<span class="${previewLate ? "red" : ""}">Pending${previewLate ? " \u2014 preview SLA missed" : ""}</span><br><span style="color:#9a958c">preview target ${previewDue}</span>`}</td>
    <td>${d.album_handover_date ? `${esc(d.album_handover_date)}<br>to ${esc(d.receiver_name || "")}<br><span style="color:#9a958c">${esc(d.signature_note || "")}</span>` : `<span class="${albumLate ? "red" : ""}">Pending${albumLate ? " \u2014 album SLA missed" : ""}</span>`}</td>
    <td>${d.balance_collected ? '<span class="green">Collected</span>' : "Not collected"}</td>
    <td>${albumAction}<br><br>${payAction}</td></tr>`;
  }))).join("");
  return c.html(layout(user, "delivery", "Delivery", `
    <input class="search" data-search="#dv" placeholder="Search deliveries...">
    <table id="dv"><thead><tr><th>Event</th><th>Soft copy</th><th>Album handover</th><th>Balance</th><th>Actions</th></tr></thead><tbody>${body}</tbody></table>
    <p style="color:#9a958c;font-size:13px">SLA targets: edited preview in ${await getSetting(c, "preview_sla_weeks", "4")} weeks, album in ${await getSetting(c, "album_sla_weeks", "6")} weeks.</p>`));
});
app.get("/money", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const [events, costs, expTotal] = await Promise.all([
    dbAll(c, "SELECT * FROM events WHERE status != 'Cancelled' ORDER BY event_date"),
    dbAll(c, "SELECT event_id, COALESCE(SUM(amount),0) total, COALESCE(SUM(CASE WHEN paid=1 THEN amount ELSE 0 END),0) paid FROM costs GROUP BY event_id"),
    dbFirst(c, "SELECT COALESCE(SUM(amount),0) s FROM expenses")
  ]);
  const costByEvent = new Map(costs.map((r) => [r.event_id, r]));
  let totalPackage = 0, totalAdvance = 0, totalOutstanding = 0, totalProfit = 0, costsPaid = 0;
  const revByMonth = {};
  const rows = (await Promise.all(events.map(async (e) => {
    const cost = costByEvent.get(e.id) || { total: 0, paid: 0 };
    const profit = e.total - cost.total;
    totalPackage += e.total;
    totalAdvance += e.advance;
    totalProfit += profit;
    costsPaid += cost.paid;
    if (e.balance_due) totalOutstanding += e.balance;
    const m = e.event_date.slice(0, 7);
    revByMonth[m] = (revByMonth[m] || 0) + e.total;
    const payForm = e.balance > 0 ? `<form class="inline-form" method="POST" action="/bookings/${e.id}/payment"><input type="hidden" name="_idem" value="${await idemToken(c, "booking:payment")}"><input type="hidden" name="return" value="/money"><input name="amount" type="number" min="1" max="${e.balance}" placeholder="Rs" style="width:90px" required> <button class="btn-small" type="submit">Record balance payment</button></form>` : '<span class="green">Settled</span>';
    return `<tr><td><b>${esc(e.couple)}</b><br>${esc(e.event_type)} \xB7 ${esc(e.event_date)}</td>
    <td>${money(e.total)}</td><td>${money(cost.total)}</td><td class="${profit >= 0 ? "green" : "red"}">${money(profit)}</td>
    <td>${money(e.advance)}</td><td>${e.balance > 0 ? money(e.balance) : "\u2014"}${e.balance_due ? " (due)" : e.balance > 0 ? " (upcoming)" : ""}</td><td>${payForm}</td></tr>`;
  }))).join("");
  const netCash = totalAdvance - expTotal.s - costsPaid;
  const months = Object.keys(revByMonth).sort();
  const maxRev = Math.max(1, ...months.map((m) => revByMonth[m]));
  const chart = months.map((m) => `<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:13px"><span>${m}</span><span>${money(revByMonth[m])}</span></div><div class="bar"><div style="width:${Math.round(revByMonth[m] / maxRev * 100)}%"></div></div></div>`).join("");
  return c.html(layout(user, "money", "Money & P&L", `
    <div class="cards">
      <div class="card"><div class="k">Total package value</div><div class="v">${money(totalPackage)}</div></div>
      <div class="card"><div class="k">Advance received</div><div class="v">${money(totalAdvance)}</div></div>
      <div class="card"><div class="k">Outstanding (due)</div><div class="v amber">${money(totalOutstanding)}</div></div>
      <div class="card"><div class="k">Total event profit</div><div class="v green">${money(totalProfit)}</div></div>
      <div class="card"><div class="k">General expenses</div><div class="v">${money(expTotal.s)}</div></div>
      <div class="card"><div class="k">Net cash</div><div class="v">${money(netCash)}</div></div>
    </div>
    <div class="panel"><h3>Monthly revenue (by event date)</h3>${chart}</div>
    <div class="panel"><h3>Per-event P&L</h3>
    <p style="color:#9a958c;font-size:13px;margin-top:0">Profit = package \u2212 team \u2212 printing \u2212 travel. Net cash = advance received \u2212 general expenses \u2212 costs paid so far.</p>
    <table><thead><tr><th>Event</th><th>Package</th><th>Costs</th><th>Profit</th><th>Advance</th><th>Balance</th><th>Payment</th></tr></thead><tbody>${rows}</tbody></table></div>`));
});
app.get("/expenses", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const expenses = await dbAll(c, `SELECT x.*, e.couple FROM expenses x LEFT JOIN events e ON e.id = x.event_id ORDER BY x.expense_date DESC`);
  const total = expenses.reduce((s, x) => s + x.amount, 0);
  const rows = expenses.map((x) => `<tr><td>${esc(x.expense_date)}</td><td>${esc(x.category)}</td><td>${money(x.amount)}</td><td>${x.couple ? esc(x.couple) : "General studio"}</td><td>${esc(x.note || "")}</td><td><form class="inline-form" method="POST" action="/expenses/${x.id}/delete" onsubmit="return confirm('Delete this expense?')"><button class="btn-small danger" type="submit">Delete</button></form></td></tr>`).join("");
  const events = await dbAll(c, "SELECT id, couple FROM events WHERE status != 'Cancelled' ORDER BY event_date");
  const newIdem = await idemToken(c, "expense:new");
  return c.html(layout(user, "expenses", "Expenses", `
    <div class="cards"><div class="card"><div class="k">Total expenses</div><div class="v">${money(total)}</div></div></div>
    <input class="search" data-search="#ex" placeholder="Search expenses...">
    <table id="ex"><thead><tr><th>Date</th><th>Category</th><th>Amount</th><th>Event</th><th>Note</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="panel" style="margin-top:18px"><h3>Log expense</h3>
    <form method="POST" action="/expenses/new"><input type="hidden" name="_idem" value="${newIdem}"><div class="form-grid">
      <div><label>Category *</label><select name="category"><option>Equipment</option><option>Travel</option><option>Printing</option><option>Studio rent</option><option>Misc</option></select></div>
      <div><label>Amount (Rs) *</label><input name="amount" type="number" min="1" required></div>
      <div><label>Date *</label><input name="expense_date" type="date" value="${todayISO()}" required></div>
      <div><label>Event (optional)</label><select name="event_id"><option value="">General studio</option>${events.map((e) => `<option value="${e.id}">${esc(e.couple)}</option>`).join("")}</select></div>
      <div><label>Note</label><input name="note"></div>
    </div><button type="submit">Add expense</button></form></div>`));
});
app.post("/expenses/new", requireRole("owner", "manager"), async (c) => {
  const f = await c.req.parseBody();
  const idem = await consumeIdem(c, String(f._idem || ""), "expense:new");
  if (!idem.ok) return c.text(idemError(idem.reason), 409);
  const amount = Number(f.amount);
  const date = String(f.expense_date || "");
  const category = String(f.category || "").trim();
  if (!category || !Number.isFinite(amount) || amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return c.text("Invalid expense: category, positive amount and valid date required.", 400);
  }
  await dbRun(
    c,
    "INSERT INTO expenses (category, amount, event_id, expense_date, note) VALUES (?, ?, ?, ?, ?)",
    category,
    Math.floor(amount),
    f.event_id ? Number(f.event_id) : null,
    date,
    String(f.note || "")
  );
  return c.redirect("/expenses", 302);
});
app.post("/expenses/:id/delete", requireRole("owner", "manager"), async (c) => {
  const x = await dbFirst(c, "SELECT * FROM expenses WHERE id = ?", c.req.param("id"));
  if (!x) return c.text("Expense not found", 404);
  await dbRun(c, "DELETE FROM expenses WHERE id = ?", x.id);
  return c.redirect("/expenses", 302);
});
app.get("/reminders", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const studio = await getSetting(c, "studio_name", "Photo Studio Pipeline");
  const phone = await getSetting(c, "studio_phone", "");
  const due = await dbAll(c, "SELECT * FROM events WHERE balance_due = 1 AND balance > 0 AND status != 'Cancelled' ORDER BY balance DESC");
  const proofReady = await dbAll(c, `SELECT e.* FROM events e JOIN proofs p ON p.event_id = e.id WHERE p.status = 'Sent' AND e.status != 'Cancelled'`);
  const deliveryReady = await dbAll(c, `SELECT e.* FROM events e JOIN albums a ON a.event_id = e.id WHERE a.print_status = 'Printed' AND a.delivery_status = 'Pending' AND e.status != 'Cancelled'`);
  const upcoming = await dbAll(c, "SELECT * FROM events WHERE status = ? AND event_date >= ? ORDER BY event_date LIMIT 5", "Booked", todayISO());
  const wa = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;
  const card = (title, text) => `<div class="panel"><h3>${title}</h3><p style="white-space:pre-wrap;font-size:14px">${esc(text)}</p>
    <p><a href="${wa(text)}" target="_blank" rel="noopener">Open in WhatsApp</a> \xB7 <button type="button" onclick="navigator.clipboard.writeText(${JSON.stringify(text).replace(/</g, "\\u003c")});this.textContent='Copied';">Copy text</button></p></div>`;
  const sections = [];
  for (const e of due) {
    sections.push(card(
      `Balance due \u2014 ${e.couple} (${money(e.balance)})`,
      `Assalam-o-Alaikum ${e.couple}! This is ${studio}. A gentle reminder that a balance of ${money(e.balance)} is due for your ${e.event_type} (${e.event_date}). You can pay by cash, bank transfer or JazzCash. Thank you! ${phone}`
    ));
  }
  for (const e of proofReady) {
    sections.push(card(
      `Proof ready \u2014 ${e.couple}`,
      `Assalam-o-Alaikum ${e.couple}! Your proof gallery for the ${e.event_type} (${e.event_date}) is ready. Please review your photos and share your favourites and any revision notes with us. \u2014 ${studio} ${phone}`
    ));
  }
  for (const e of deliveryReady) {
    sections.push(card(
      `Delivery ready \u2014 ${e.couple}`,
      `Assalam-o-Alaikum ${e.couple}! Great news \u2014 your album for the ${e.event_type} (${e.event_date}) is printed and ready for collection. Please visit the studio at your convenience. \u2014 ${studio} ${phone}`
    ));
  }
  for (const e of upcoming) {
    sections.push(card(
      `Shoot-day reminder \u2014 ${e.couple} (${e.event_date})`,
      `Assalam-o-Alaikum ${e.couple}! Reminder: your ${e.event_type} shoot is on ${e.event_date} at ${e.venue || "the venue"}. Our team will arrive on time. Please keep the venue contact handy. \u2014 ${studio} ${phone}`
    ));
  }
  return c.html(layout(user, "reminders", "Reminders", `
    <p style="color:#9a958c;font-size:13px">WhatsApp-ready texts with real amounts and dates filled in. One tap to copy, or open directly in WhatsApp.</p>
    ${sections.join("") || '<div class="panel">No reminders pending.</div>'}`));
});
function csvEscape(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
app.get("/reports", requireRole("owner", "manager"), async (c) => {
  const user = c.get("user");
  const type = c.req.query("type") || "pending";
  let title = "", head = "", rows = "";
  if (type === "pending") {
    title = "Pending deliveries";
    const data = await dbAll(c, `SELECT e.couple, e.event_type, e.event_date, e.status, a.due_date FROM events e
      JOIN albums a ON a.event_id = e.id WHERE a.delivery_status != 'Delivered' AND e.status != 'Cancelled' ORDER BY a.due_date`);
    head = "<tr><th>Event</th><th>Type</th><th>Event date</th><th>Status</th><th>Album due</th></tr>";
    rows = data.map((d) => `<tr><td>${esc(d.couple)}</td><td>${esc(d.event_type)}</td><td>${esc(d.event_date)}</td><td>${esc(d.status)}</td><td>${esc(d.due_date)}</td></tr>`).join("");
  } else if (type === "workload") {
    title = "Editor workload";
    const data = await dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos FROM team t
      LEFT JOIN editing_jobs j ON j.editor_id = t.id WHERE t.role='editor' GROUP BY t.id ORDER BY photos DESC`);
    head = "<tr><th>Editor</th><th>Jobs</th><th>Photos</th></tr>";
    rows = data.map((d) => `<tr><td>${esc(d.name)}</td><td>${d.jobs}</td><td>${d.photos}</td></tr>`).join("");
  } else if (type === "pl") {
    title = "Monthly P&L";
    const rev = await dbAll(c, "SELECT substr(event_date,1,7) m, COALESCE(SUM(total),0) revenue FROM events WHERE status != 'Cancelled' GROUP BY m ORDER BY m");
    const exp = await dbAll(c, "SELECT substr(expense_date,1,7) m, COALESCE(SUM(amount),0) expenses FROM expenses GROUP BY m");
    const expMap = new Map(exp.map((e) => [e.m, e.expenses]));
    head = "<tr><th>Month</th><th>Revenue</th><th>Expenses</th><th>Net</th></tr>";
    rows = rev.map((r) => `<tr><td>${r.m}</td><td>${money(r.revenue)}</td><td>${money(expMap.get(r.m) || 0)}</td><td>${money(r.revenue - (expMap.get(r.m) || 0))}</td></tr>`).join("");
  } else if (type === "statement") {
    title = "Per-client statements";
    const data = await dbAll(c, "SELECT couple, event_type, event_date, total, advance, balance, status FROM events WHERE status != 'Cancelled' ORDER BY event_date");
    head = "<tr><th>Client</th><th>Event</th><th>Date</th><th>Total</th><th>Advance</th><th>Balance</th><th>Status</th></tr>";
    rows = data.map((d) => `<tr><td>${esc(d.couple)}</td><td>${esc(d.event_type)}</td><td>${esc(d.event_date)}</td><td>${money(d.total)}</td><td>${money(d.advance)}</td><td>${money(d.balance)}</td><td>${esc(d.status)}</td></tr>`).join("");
  } else if (type === "payments") {
    title = "Team payment sheet";
    const data = await dbAll(c, `SELECT c.category, c.note, c.amount, c.paid, e.couple FROM costs c JOIN events e ON e.id = c.event_id WHERE e.status != 'Cancelled' ORDER BY c.paid, e.event_date`);
    head = "<tr><th>Event</th><th>Cost</th><th>Detail</th><th>Amount</th><th>Paid?</th></tr>";
    rows = data.map((d) => `<tr><td>${esc(d.couple)}</td><td>${esc(d.category)}</td><td>${esc(d.note || "")}</td><td>${money(d.amount)}</td><td>${d.paid ? "Yes" : "No"}</td></tr>`).join("");
  }
  const tabs = [["pending", "Pending deliveries"], ["workload", "Editor workload"], ["pl", "Monthly P&L"], ["statement", "Client statements"], ["payments", "Team payments"]].map(([t, l]) => `<a href="/reports?type=${t}" style="margin-right:14px;${t === type ? "font-weight:700;color:#f5a623" : ""}">${l}</a>`).join("");
  return c.html(layout(user, "reports", "Reports & Exports", `
    <p class="report-tabs">${tabs}</p>
    <div class="panel"><h3>${title}</h3><table><thead>${head}</thead><tbody>${rows || "<tr><td>No data.</td></tr>"}</tbody></table>
    <p class="no-print" style="margin-top:12px"><a href="/reports.csv?type=${type}">Download CSV</a> \xB7 <button type="button" onclick="window.print()">Print</button></p></div>`));
});
app.get("/reports.csv", requireRole("owner", "manager"), async (c) => {
  const type = c.req.query("type") || "pending";
  let header = [], lines = [];
  if (type === "pending") {
    header = ["Event", "Type", "Event date", "Status", "Album due"];
    const data = await dbAll(c, `SELECT e.couple, e.event_type, e.event_date, e.status, a.due_date FROM events e JOIN albums a ON a.event_id = e.id WHERE a.delivery_status != 'Delivered' AND e.status != 'Cancelled' ORDER BY a.due_date`);
    lines = data.map((d) => [d.couple, d.event_type, d.event_date, d.status, d.due_date]);
  } else if (type === "workload") {
    header = ["Editor", "Jobs", "Photos"];
    const data = await dbAll(c, `SELECT t.name, COUNT(j.id) jobs, COALESCE(SUM(j.photo_count),0) photos FROM team t LEFT JOIN editing_jobs j ON j.editor_id = t.id WHERE t.role='editor' GROUP BY t.id`);
    lines = data.map((d) => [d.name, d.jobs, d.photos]);
  } else if (type === "pl") {
    header = ["Month", "Revenue", "Expenses", "Net"];
    const rev = await dbAll(c, "SELECT substr(event_date,1,7) m, COALESCE(SUM(total),0) revenue FROM events WHERE status != 'Cancelled' GROUP BY m ORDER BY m");
    const exp = await dbAll(c, "SELECT substr(expense_date,1,7) m, COALESCE(SUM(amount),0) expenses FROM expenses GROUP BY m");
    const expMap = new Map(exp.map((e) => [e.m, e.expenses]));
    lines = rev.map((r) => [r.m, r.revenue, expMap.get(r.m) || 0, r.revenue - (expMap.get(r.m) || 0)]);
  } else if (type === "statement") {
    header = ["Client", "Event", "Date", "Total", "Advance", "Balance", "Status"];
    const data = await dbAll(c, "SELECT couple, event_type, event_date, total, advance, balance, status FROM events WHERE status != 'Cancelled' ORDER BY event_date");
    lines = data.map((d) => [d.couple, d.event_type, d.event_date, d.total, d.advance, d.balance, d.status]);
  } else if (type === "payments") {
    header = ["Event", "Cost", "Detail", "Amount", "Paid"];
    const data = await dbAll(c, `SELECT c.category, c.note, c.amount, c.paid, e.couple FROM costs c JOIN events e ON e.id = c.event_id WHERE e.status != 'Cancelled' ORDER BY c.paid, e.event_date`);
    lines = data.map((d) => [d.couple, d.category, d.note, d.amount, d.paid ? "Yes" : "No"]);
  }
  const csv = [header, ...lines].map((r) => r.map(csvEscape).join(",")).join("\n");
  return new Response(csv, { headers: { "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="photo-studio-${type}.csv"` } });
});
app.get("/settings", requireRole("owner"), async (c) => {
  const user = c.get("user");
  const keys = ["studio_name", "studio_phone", "preview_sla_weeks", "album_sla_weeks", "free_revision_rounds", "extra_revision_charge", "payment_methods"];
  const vals = {};
  for (const k of keys) vals[k] = await getSetting(c, k, "");
  const fields = keys.map((k) => `<div><label>${k.replace(/_/g, " ")}</label><input name="${k}" value="${esc(vals[k])}"></div>`).join("");
  const gcal = await getSettings(c, ["gcal_client_id", "gcal_client_secret"]);
  const gcalRow = await dbFirst(c, "SELECT * FROM calendar_tokens WHERE id = 1");
  const gcalConnected = !!(gcalRow && gcalRow.access_token);
  const gcalPanel = gcalConnected ? `<div class="panel" style="margin-top:18px"><h3>Google Calendar \u2014 connected</h3>
      <p style="font-size:14px">Bookings are being synced to your Google Calendar. A new booking creates a calendar event; edits update it; cancellations delete it. If the calendar is ever unreachable, the booking still saves \u2014 sync is best-effort.</p>
      <form method="POST" action="/settings/calendar/disconnect" onsubmit="return confirm('Disconnect Google Calendar? Bookings will no longer sync.')"><button type="submit">Disconnect Google Calendar</button></form></div>` : `<div class="panel" style="margin-top:18px"><h3>Google Calendar \u2014 not connected</h3>
      <p style="font-size:14px">Connect Google Calendar so every booking also creates a calendar event (prevents double-booking). The local conflict check still works without it.</p>
      <form method="POST" action="/settings"><div class="form-grid">
        <div><label>Google Client ID</label><input name="gcal_client_id" value="${esc(gcal.gcal_client_id)}" placeholder="...apps.googleusercontent.com"></div>
        <div><label>Google Client Secret</label><input type="password" name="gcal_client_secret" value="" placeholder="${gcal.gcal_client_secret ? "\u2022\u2022\u2022\u2022\u2022\u2022 (already set)" : "GOCSPX-..."}"></div>
      </div><button type="submit">Save Google credentials</button></form>
      <p style="font-size:14px;margin-top:10px">Then <a href="/settings/calendar/connect">Connect Google Calendar</a>. Setup steps are in README.md \u2014 in short, create an OAuth client in Google Cloud Console and add this exact redirect URI:<br><code>${esc(gcalRedirectUri(c))}</code></p></div>`;
  const didit = await diditConfig(c);
  const diditVals = await getSettings(c, ["didit_workflow_id", "didit_api_key", "didit_webhook_secret", "didit_webhook_secret_prev"]);
  const diditStatus = didit.apiKey && didit.workflowId ? `<span class="green">Connected</span> \u2014 API key ${didit.apiKeyFromWorker ? "from Worker secret" : "from Settings"}, workflow <code>${esc(didit.workflowId)}</code>${didit.workflowIdFromWorker ? " (from Worker secret)" : " (from Settings \u2014 wiped on demo reset/deploy, prefer the DIDIT_WORKFLOW_ID Worker secret)"}` : `<span class="red">Not connected</span> \u2014 add the API key and workflow ID below. Without them the app works fine; the "Send verification link" button just shows "not connected".`;
  const diditPanel = `<div class="panel" style="margin-top:18px"><h3>Didit identity verification</h3>
    <p style="font-size:14px">${diditStatus}</p>
    <p style="font-size:14px;color:#9a958c">Webhook URL (give this to Didit as the webhook destination \u2014 and as the workflow Callback URL):<br><code>${esc(new URL(c.req.url).origin)}/webhooks/didit</code></p>
    <form method="POST" action="/settings"><div class="form-grid">
      <div><label>Didit workflow ID</label><input name="didit_workflow_id" value="${esc(diditVals.didit_workflow_id)}" placeholder="bd2fa774-..."></div>
      <div><label>Didit API key ${didit.apiKeyFromWorker ? "(Worker secret set \u2014 this field is ignored)" : ""}</label><input type="password" name="didit_api_key" value="" placeholder="${diditVals.didit_api_key ? "\u2022\u2022\u2022\u2022\u2022\u2022 (already set)" : "sk_live_..."}"></div>
      <div><label>Didit webhook secret ${didit.webhookSecretFromWorker ? "(Worker secret set \u2014 this field is ignored)" : ""}</label><input type="password" name="didit_webhook_secret" value="" placeholder="${diditVals.didit_webhook_secret ? "\u2022\u2022\u2022\u2022\u2022\u2022 (already set)" : "secret from the Didit destination"}"></div>
      <div><label>Previous webhook secret (rotation, optional)</label><input type="password" name="didit_webhook_secret_prev" value="" placeholder="${diditVals.didit_webhook_secret_prev ? "\u2022\u2022\u2022\u2022\u2022\u2022 (already set)" : ""}"></div>
    </div><button type="submit">Save Didit settings</button></form>
    <p style="font-size:13px;color:#9a958c">Keys are never shown on this page once saved \u2014 leave a field blank to keep its current value. The API key is best stored as a Cloudflare Worker secret (DIDIT_API_KEY); the Settings field is the fallback. The workflow ID is best stored as the DIDIT_WORKFLOW_ID Worker secret \u2014 values typed here live in D1 and are wiped on demo reset / deploy. Note: the Didit account balance is currently $0, so live checks are paused until top-up; sandbox testing is free.</p></div>`;
  const groq = await groqConfig(c);
  const groqVals = await getSettings(c, ["groq_api_key", "groq_model"]);
  const groqStatus = groq.apiKey ? `<span class="green">Connected</span> \u2014 model <code>${esc(groq.model)}</code>${groq.apiKeyFromWorker ? " (key from Worker secret)" : ""}` : `<span class="red">Not connected</span> \u2014 the chat widget will show "Chatbot not connected yet".`;
  const groqPanel = `<div class="panel" style="margin-top:18px"><h3>Studio chatbot (Groq)</h3>
    <p style="font-size:14px">${groqStatus}</p>
    <form method="POST" action="/settings"><div class="form-grid">
      <div><label>Groq API key ${groq.apiKeyFromWorker ? "(Worker secret set \u2014 this field is ignored)" : ""}</label><input type="password" name="groq_api_key" value="" placeholder="${groqVals.groq_api_key ? "\u2022\u2022\u2022\u2022\u2022\u2022 (already set)" : "gsk_..."}"></div>
      <div><label>Groq model</label><input name="groq_model" value="${esc(groq.model)}" placeholder="openai/gpt-oss-120b"></div>
    </div><button type="submit">Save Groq settings</button></form>
    <p style="font-size:13px;color:#9a958c">Get a free key at console.groq.com/keys. The key is never shown on this page once saved \u2014 leave it blank to keep its current value. The chatbot answers from the studio's live data, scoped to each user's role. Prefer the GROQ_API_KEY Worker secret \u2014 a key typed here lives in D1 and is wiped on demo reset / deploy.</p></div>`;
  return c.html(layout(user, "settings", "Settings", `
    <form method="POST" action="/settings"><div class="form-grid">${fields}</div><button type="submit">Save settings</button></form>
    ${gcalPanel}
    ${diditPanel}
    ${groqPanel}
    <div class="panel" style="margin-top:18px"><h3>Demo data</h3>
    <p style="font-size:14px">Reload the original 9-event demo dataset. This wipes all current data and re-seeds it.</p>
    <form method="POST" action="/settings/reset-demo" onsubmit="return confirm('Reset all data to the demo dataset?')"><button type="submit">Reset demo data</button></form></div>`));
});
app.post("/settings", requireRole("owner"), async (c) => {
  const f = await c.req.parseBody();
  const keys = ["studio_name", "studio_phone", "preview_sla_weeks", "album_sla_weeks", "free_revision_rounds", "extra_revision_charge", "payment_methods", "gcal_client_id", "didit_workflow_id", "groq_model"];
  for (const k of keys) {
    if (f[k] !== void 0) await dbRun(c, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", k, String(f[k]));
  }
  const secretKeys = ["gcal_client_secret", "didit_api_key", "didit_webhook_secret", "didit_webhook_secret_prev", "groq_api_key"];
  for (const k of secretKeys) {
    const v = String(f[k] || "").trim();
    if (v) await dbRun(c, "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", k, v);
  }
  return c.redirect("/settings", 302);
});
app.get("/settings/calendar/connect", requireRole("owner"), async (c) => {
  const s = await getSettings(c, ["gcal_client_id", "gcal_client_secret"]);
  if (!s.gcal_client_id || !s.gcal_client_secret) {
    return c.html(layout(c.get("user"), "settings", "Google Calendar", `<div class="alert">Save your Google Client ID and Client Secret in Settings first (see README.md for the setup steps).</div><p><a href="/settings">Back to Settings</a></p>`), 400);
  }
  const state = randomToken();
  setCookie(c, "gcal_state", state, { httpOnly: true, path: "/", maxAge: 600, sameSite: "Lax" });
  const params = new URLSearchParams({
    client_id: s.gcal_client_id,
    redirect_uri: gcalRedirectUri(c),
    response_type: "code",
    scope: GCAL_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state
  });
  return c.redirect(`${GCAL_AUTH_URL}?${params}`, 302);
});
app.get("/settings/calendar/callback", requireRole("owner"), async (c) => {
  const code = c.req.query("code") || "";
  const state = c.req.query("state") || "";
  const saved = getCookie(c, "gcal_state");
  if (!code || !state || state !== saved) {
    return c.html(layout(c.get("user"), "settings", "Google Calendar", `<div class="alert">Google Calendar authorization failed or was cancelled. Please try again from Settings.</div><p><a href="/settings">Back to Settings</a></p>`), 400);
  }
  const s = await getSettings(c, ["gcal_client_id", "gcal_client_secret"]);
  const res = await fetch(GCAL_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: s.gcal_client_id, client_secret: s.gcal_client_secret, redirect_uri: gcalRedirectUri(c), grant_type: "authorization_code" })
  });
  if (!res.ok) {
    return c.html(layout(c.get("user"), "settings", "Google Calendar", `<div class="alert">Google refused the authorization (${res.status}). Check the Client ID/secret and that the redirect URI matches exactly, then try again.</div><p><a href="/settings">Back to Settings</a></p>`), 400);
  }
  const data = await res.json();
  await dbRun(
    c,
    `INSERT INTO calendar_tokens (id, provider, access_token, refresh_token, expires_at, calendar_id, created_at)
    VALUES (1, 'google', ?, ?, ?, 'primary', ?) ON CONFLICT(id) DO UPDATE SET access_token = excluded.access_token, refresh_token = excluded.refresh_token, expires_at = excluded.expires_at`,
    data.access_token,
    data.refresh_token || "",
    Date.now() + (data.expires_in || 3600) * 1e3,
    Date.now()
  );
  deleteCookie(c, "gcal_state", { path: "/" });
  return c.redirect("/settings", 302);
});
app.post("/settings/calendar/disconnect", requireRole("owner"), async (c) => {
  await dbRun(c, "DELETE FROM calendar_tokens WHERE id = 1");
  return c.redirect("/settings", 302);
});
app.post("/settings/reset-demo", requireRole("owner"), async (c) => {
  const stmts = SEED.map((sql) => c.env.DB.prepare(sql));
  await c.env.DB.batch(stmts);
  return c.redirect("/dashboard", 302);
});
app.get("/roles", requireRole("owner"), async (c) => {
  const user = c.get("user");
  const users = await dbAll(c, "SELECT username, role, display_name FROM users ORDER BY id");
  const rows = users.map((u) => `<tr><td><b>${esc(u.username)}</b></td><td>${esc(u.display_name)}</td><td>${esc(u.role)}</td></tr>`).join("");
  return c.html(layout(user, "roles", "Roles", `
    <table><thead><tr><th>Username</th><th>Name</th><th>Role</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="panel" style="margin-top:16px"><h3>Role rules (enforced server-side on every route)</h3>
    <ul style="font-size:14px;line-height:1.8">
    <li><b>Owner</b> \u2014 everything, including all money figures, Settings, Roles and demo reset.</li>
    <li><b>Manager</b> \u2014 bookings, events, team, attendance, money, delivery, reports, calendar, editing and proofing. NO Settings, NO Roles, NO demo reset, and NO team delete.</li>
    <li><b>Editor</b> \u2014 only their assigned editing jobs + the proofing status of those jobs, plus marking their OWN attendance from the dashboard. No money figures, no bookings, no P&amp;L.</li>
    <li><b>Photographer</b> \u2014 only their own shoots (date, venue, checklist), plus marking their OWN attendance from the dashboard. No editing, no money.</li>
    <li><b>Studio chatbot</b> \u2014 owner/manager see everything; editor/photographer only their own jobs/shoots and attendance.</li>
    </ul></div>`));
});
app.notFound((c) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login", 302);
  return c.html(layout(user, "", "Not found", '<div class="alert">That page does not exist.</div>'), 404);
});
var index_default = app;
export {
  index_default as default
};
