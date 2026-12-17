"""Start e2e/fake_world_server.py 8124 first (after building the frontend), then run this."""
import os

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("BASE_URL", "http://127.0.0.1:8124")
SHOTS = os.environ.get("SHOTS")

with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
    errors: list[str] = []
    page = b.new_page(viewport={"width": 1280, "height": 860})
    page.on("pageerror", lambda e: errors.append(str(e)))
    shot = lambda t, n: SHOTS and t.screenshot(path=f"{SHOTS}/{n}.png")

    page.goto(BASE)
    page.wait_for_timeout(2500)
    shot(page, "hero")
    page.get_by_role("textbox", name="City").fill("Pun")
    page.locator("form").get_by_role("button", name="Pune, India").click()
    expect(page.get_by_text("Resolving the city").or_(page.get_by_text("(test data)")).first).to_be_visible()
    page.wait_for_timeout(700)
    shot(page, "running")
    expect(page.get_by_label("Grade C").or_(page.get_by_label("Grade B")).or_(page.get_by_label("Grade D")).or_(page.get_by_label("Grade F")).or_(page.get_by_label("Grade A")).first).to_be_visible(timeout=15000)
    expect(page.get_by_text("Road coverage is good")).to_be_visible()
    expect(page.get_by_role("region", name="Map of flagged issues")).to_be_visible()
    page.wait_for_timeout(800)
    shot(page, "report")
    page.screenshot(path=f"{SHOTS}/report-full.png", full_page=True) if SHOTS else None

    # A second check of the same city comes from the cache.
    page.reload()
    page.get_by_role("textbox", name="City").fill("Pune, India")
    page.get_by_role("button", name="Check map").click()
    expect(page.get_by_text("From a recent check")).to_be_visible(timeout=10000)

    page.get_by_role("textbox", name="City").fill("Nowhere Land")
    page.get_by_role("button", name="Check map").click()
    expect(page.get_by_text("Couldn't find")).to_be_visible(timeout=10000)

    m = b.new_page(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    m.goto(BASE)
    m.wait_for_timeout(2500)
    shot(m, "mobile")
    assert not errors, errors
    b.close()
    print("E2E PASSED")
