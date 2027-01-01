// Unused files make eager reads visible even for this short book.
import { zipSync, strToU8 } from 'fflate'

export const epub = Buffer.from(
  zipSync({
    mimetype: strToU8('application/epub+zip'),
    'cover.jpg': [new Uint8Array(512 * 1024), { level: 0 }],
    'Book/unused.xhtml': [new Uint8Array(512 * 1024), { level: 0 }],
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="Book/content.opf"/></rootfiles></container>',
    ),
    'Book/content.opf': strToU8(
      '<package><manifest><item id="a" href="chapter.xhtml"/><item id="b" href="two.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
    ),
    'Book/chapter.xhtml': strToU8(
      '<html xmlns="http://www.w3.org/1999/xhtml"><body><section><h1>Opening</h1><p>I made it in time for the train.</p><p>' +
        'I went to the station. '.repeat(100) +
        '</p></section><img src="https://untrusted.invalid/pixel"/><script>throw Error("untrusted")</script></body></html>',
    ),
    'Book/two.xhtml': strToU8(
      '<html><body><section><h2>End</h2><div>Before <em>this</em><p>Middle.</p>After <b>that.</b></div><script>never display</script><table><tr><td>A</td><td>B</td></tr></table></section></body></html>',
    ),
  }),
)
