export const EMAIL_SUBJECT = "nskien.com";

export function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character],
  );
}

function renderPage({ description, body, templateClass = "tmpl-contact" }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Kien Nguyen</title>
    <meta name="description" content="${escapeHtml(description)}">
    <link rel="stylesheet" href="/css/index.css">
    <link rel="stylesheet" href="/css/contact.css">
    <link rel="icon" href="/img/favicon.ico">
    <script data-goatcounter="https://analytics.nskien.com/count" async src="https://analytics.nskien.com/count.js"></script>
  </head>
  <body>
    <header></header>

    <main class="${templateClass}">

      <h1 class="about"><a href="/">Kien Nguyen</a></h1>

${body}
    </main>

    <footer></footer>
  </body>
</html>
`;
}

export function renderContactForm({ name = "", email = "", error = "" } = {}) {
  return `<h1>contact me</h1>

<p>I <strong>personally read and reply to every email</strong> (no AI, no assistant).</p>
${error ? `\n<p class="contact-error" role="alert">${escapeHtml(error)}</p>\n` : "\n"}<form action="/contact" method="post" id="contact">
  <label for="name">your full <strong>name</strong></label>
  <input type="text" name="name" id="name" autocomplete="name" value="${escapeHtml(name)}" required>

  <label for="email">your <strong>email</strong> address</label>
  <input type="email" name="email" id="email" autocomplete="email" value="${escapeHtml(email)}" required>

  <input id="url" type="url" name="url" autocomplete="off" tabindex="-1">

  <label for="lastname">prove you are human: type <strong>my last name</strong> (shown above)</label>
  <input type="text" id="lastname" name="lastname" autocomplete="off" required>

  <input type="submit" value="email me">
</form>`;
}

export function renderContactPage({ name = "", email = "", error = "" } = {}) {
  return renderPage({
    description: "Say hello to Kien. He personally reads and replies to every email.",
    body: renderContactForm({ name, email, error }),
  });
}

export function renderConfirmationPage({ name, email }) {
  const body = `<h1>reply to my email</h1>

<p>Thanks ${escapeHtml(name)}.</p>

<p>Please check your <strong>${escapeHtml(email)}</strong> email now.</p>

<p>You should have an email from me with the subject "<strong>${EMAIL_SUBJECT}</strong>". Please reply to that email.</p>

<p>You are in my contacts, "white-listed" in my system, so I will personally see it.</p>

<p><strong>Please add me to your contacts too</strong>, so your inbox knows my emails are not spam.</p>`;

  return renderPage({ description: "Reply to my email.", body });
}

export function renderTemporaryErrorPage({
  title = "something went wrong",
  message = "The email did not go out — sending is temporarily unavailable. Please try again in a little while.",
} = {}) {
  const body = `<h1>${escapeHtml(title)}</h1>

<p>${escapeHtml(message)}</p>

<p><a href="/contact/">← back to the form</a></p>`;

  return renderPage({ description: "Sending is temporarily unavailable.", body });
}
