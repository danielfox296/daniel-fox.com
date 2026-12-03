/* daniel-fox.com contact form (Dec 3, 2026).

   Why this file exists: the form used to post to FormSubmit, with
   https://signetartists.com/enquiry.js redirecting it to the shared enquiry
   endpoint (a Google Apps Script web app that logs to a sheet and emails
   Daniel). Every message the form ever delivered was spam, and part of it
   came straight to the FormSubmit address printed in the page's HTML,
   skipping the page entirely. So the form now has no public address in its
   HTML: this script sends it to the same enquiry endpoint, and a bot that
   only reads the HTML has nowhere to post.

   Spam checks (all free, nothing for a real person to solve):
     - too fast: sent less than MIN_SECONDS after the page opened
     - trap field: an off-screen field people never see ("Leave this blank")
     - gibberish: a name, company or message that is one long run of
       random upper and lower case letters
     - sales pitch: the message uses wording from cold pitches we receive

   Nothing is dropped. A message that trips a check is still sent, with the
   subject "Likely spam from daniel-fox.com" and a "Spam check" line saying
   which check it tripped, so it can be filtered out of the inbox and still
   found if a real enquiry is ever caught by mistake. (A silent trap lost a
   real enquiry on signetartists.com in Aug 2026; never drop one silently.)

   The checks are exported on window.DFContactChecks for testing. */
(function () {
  "use strict";

  var ENDPOINT = "https://script.google.com/macros/s/AKfycbw4WojjT1h0DfgxeECpG1ud0Hg3FeiqJFE-EA1veNaqOw9VFH0LU2O1sqN_I9rgKruxEA/exec";
  var MIN_SECONDS = 4;
  var TIMEOUT_MS = 15000;
  var REAL_SUBJECT = "New inquiry from daniel-fox.com";
  var SPAM_SUBJECT = "Likely spam from daniel-fox.com";

  // Wording from cold pitches. Matched as whole phrases, case ignored.
  var PITCH_PHRASES = [
    "line of credit", "business loan", "working capital", "merchant cash advance",
    "qualify for", "pre-approved", "preapproved", "funding options",
    "backlink", "guest post", "link building", "first page of google",
    "rank your website", "special offers", "add me", "news and updates",
    "crypto", "bitcoin", "unsubscribe"
  ];

  // One word of 10 or more letters that flips between upper and lower case
  // 6 or more times, like "mUZHzndDcgMjWohhihNlowG". Real names
  // ("McAllister", "MacKenzie"), brands ("HubSpot") and all-caps words
  // ("BRIGHTWATER") and run-together names ("McDonaldsFranchise") flip
  // five times or fewer.
  function isGibberish(value) {
    var words = String(value || "").trim().split(/\s+/);
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (!/^[A-Za-z]{10,}$/.test(w)) continue;
      var flips = 0;
      for (var j = 1; j < w.length; j++) {
        var up = w.charAt(j) !== w.charAt(j).toLowerCase();
        var wasUp = w.charAt(j - 1) !== w.charAt(j - 1).toLowerCase();
        if (up !== wasUp) flips++;
      }
      if (flips >= 6) return true;
    }
    return false;
  }

  function pitchPhrase(message) {
    var text = " " + String(message || "").toLowerCase().replace(/\s+/g, " ") + " ";
    for (var i = 0; i < PITCH_PHRASES.length; i++) {
      var p = PITCH_PHRASES[i];
      var at = text.indexOf(p);
      if (at === -1) continue;
      var before = text.charAt(at - 1), after = text.charAt(at + p.length);
      if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return p;
    }
    return "";
  }

  // fields: {name, company, message, trap}; seconds: time since page opened.
  function spamReasons(fields, seconds) {
    var reasons = [];
    if (seconds < MIN_SECONDS) reasons.push("sent " + seconds.toFixed(1) + " seconds after the page opened");
    if (String(fields.trap || "").trim()) reasons.push("filled in the hidden field");
    if (isGibberish(fields.name) || isGibberish(fields.company) || isGibberish(fields.message)) {
      reasons.push("random letters in the name, company or message");
    }
    var p = pitchPhrase(fields.message);
    if (p) reasons.push('sales wording ("' + p + '")');
    return reasons;
  }

  window.DFContactChecks = { isGibberish: isGibberish, pitchPhrase: pitchPhrase, spamReasons: spamReasons, MIN_SECONDS: MIN_SECONDS };

  if (typeof document === "undefined") return;
  var form = document.querySelector("form[data-contact]");
  if (!form) return;
  var button = form.querySelector('[type="submit"]');
  var note = form.querySelector("[data-contact-note]");
  var opened = Date.now();

  if (!window.fetch || !window.FormData || !window.URLSearchParams) {
    if (note) {
      note.textContent = "This browser can't send the form. Grab a time directly below instead.";
      note.hidden = false;
    }
    return;
  }
  if (button) button.disabled = false;

  function say(text) {
    if (!note) return;
    note.textContent = text;
    note.hidden = !text;
  }

  // The page the visitor was on before the form, when it is on this site.
  function cameFrom() {
    try {
      if (!document.referrer) return "";
      var r = new URL(document.referrer);
      if (r.origin !== location.origin || r.pathname === location.pathname) return "";
      return r.pathname;
    } catch (err) {
      return "";
    }
  }

  var label = button ? button.textContent : "";
  function ready() {
    form.removeAttribute("data-sending");
    if (button) { button.disabled = false; button.textContent = label; }
  }
  // Coming back with the Back button shows the form as it was left.
  window.addEventListener("pageshow", function () { if (form.getAttribute("data-sending")) ready(); });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (form.getAttribute("data-sending")) return;
    if (form.reportValidity && !form.reportValidity()) return;
    form.setAttribute("data-sending", "1");
    if (button) { button.disabled = true; button.textContent = "Sending"; }
    say("");

    var get = function (n) { var el = form.elements[n]; return el ? el.value : ""; };
    var reasons = spamReasons({
      name: get("name"), company: get("company"), message: get("message"), trap: get("_hp")
    }, (Date.now() - opened) / 1000);

    var data = new URLSearchParams();
    new FormData(form).forEach(function (v, k) {
      if (typeof v === "string" && k !== "_hp") data.append(k, v);
    });
    data.set("_subject", reasons.length ? SPAM_SUBJECT : REAL_SUBJECT);
    if (reasons.length) data.append("Spam check", reasons.join("; "));
    data.append("_page", location.href);
    var from = cameFrom();
    if (from) data.append("Came from", from);
    var next = get("_next") || "thanks.html";

    var settled = false;
    function failed() {
      if (settled) return;
      settled = true;
      ready();
      say("That didn't go through. Please try again, or grab a time directly below.");
    }
    var timer = setTimeout(failed, TIMEOUT_MS);

    fetch(ENDPOINT, { method: "POST", body: data })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        clearTimeout(timer);
        if (settled) return;
        if (j && j.ok) {
          settled = true;
          location.href = next;
        } else {
          failed();
        }
      })
      .catch(function () { clearTimeout(timer); failed(); });
  });
})();
