"""Smoke-test the built React app with a local Vite preview server."""

import os

from playwright.sync_api import expect, sync_playwright


def check_page(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 1000})
    requests = []
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: requests.append(request.url)
            if request.resource_type in ("fetch", "xhr") else None)
    page.goto("http://127.0.0.1:4173/demo")
    expect(page.locator(".ov-week button")).to_have_count(7)
    page.evaluate("document.fonts.ready")
    assert not requests, requests
    assert page.locator(".demo-shell").evaluate("el => el.scrollWidth <= el.clientWidth")
    page.locator(".ov-week button").first.press("Enter")
    expect(page.locator(".ov-summary")).to_contain_text("105")
    page.get_by_role("button", name="المواد").click()
    expect(page.locator(".ov-level").first).to_contain_text("حفظ القرآن")
    page.locator("header a").first.click()
    preview = page.locator(".landing-hero-visual img")
    expect(preview).to_be_visible()
    preview.evaluate("img => img.decode()")
    page.locator(".landing-primary-action").first.click()
    expect(page.locator(".ov-week")).to_be_visible()
    page.locator('a[href="/login"]').click()
    expect(page.locator("#login-email")).to_be_visible()
    assert not errors, errors
    page.close()
    print(f"Dashboard, home and login passed at {width}px", flush=True)


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"))
        try:
            for width in (1360, 390, 320):
                check_page(browser, width)
        finally:
            browser.close()
