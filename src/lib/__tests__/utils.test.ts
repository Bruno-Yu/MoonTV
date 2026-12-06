import { cleanHtmlTags } from '@/lib/utils';

// Source descriptions arrive as HTML; the detail page renders them as text.
describe('cleanHtmlTags', () => {
  it('turns tags into single line breaks and decodes &nbsp;', () => {
    expect(cleanHtmlTags('<p>第一段</p><br/><br/><p>第二&nbsp;段</p>')).toBe(
      '第一段\n第二 段'
    );
  });

  it('collapses runs of spaces and tabs but keeps line breaks', () => {
    expect(cleanHtmlTags('a  \t b\nc')).toBe('a b\nc');
  });

  it('returns "" for empty input', () => {
    expect(cleanHtmlTags('')).toBe('');
    expect(cleanHtmlTags(undefined as unknown as string)).toBe('');
  });
});
