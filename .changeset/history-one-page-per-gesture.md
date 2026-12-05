---
"@qlan-ro/mainframe-ui": patch
---

Scrolling up to the top of the plain transcript list loads one page of older messages instead of two: a page that had just landed no longer counted as the reader asking for the next one, which moved what they were reading by the second page's height.
