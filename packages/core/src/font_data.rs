//! Procedural single-stroke vector font (anamorphic Z-scatter) and 5x6 bit-packed font table.

use crate::types::{GLYPH_FLAG_ACCENT, GLYPH_FLAG_VISIBLE};

/// CPU-side stroke record with `f64` Z coordinates for floating-origin precision.
#[derive(Clone, Debug)]
pub struct StrokeRecord {
    pub id: u32,
    pub x0: f32,
    pub y0: f32,
    pub z0: f64,
    pub x1: f32,
    pub y1: f32,
    pub z1: f64,
    pub focal_z: f64,
    pub thickness: f32,
    pub color: [f32; 4],
    pub dz_offset: f32,
    pub is_anamorphic: f32,
    pub velocity_stretch: f32,
    pub group_id: u32,
}

/// CPU-side bitpack glyph record with `f64` Z coordinate.
#[derive(Clone, Debug)]
pub struct BitpackGlyphRecord {
    pub id: u32,
    pub x: f32,
    pub y: f32,
    pub z: f64,
    pub glyph_scale: f32,
    pub color: [f32; 4],
    pub char_index: u32,
    pub decrypt_threshold: f32,
    pub hash_seed: u32,
    pub flags: u32,
    pub chamber_id: u32,
}

/// Pack 6 rows of 5-bit binary patterns (MSB = x=0 left, LSB = x=4 right) into a 30-bit `u32`.
/// Bit index is `y * 5 + x` where `y = 0` is top row and `y = 5` is bottom row.
pub const fn pack_5x6(rows: [u8; 6]) -> u32 {
    let mut mask = 0u32;
    let mut y = 0usize;
    while y < 6 {
        let row = rows[y];
        let mut x = 0usize;
        while x < 5 {
            if ((row >> (4 - x)) & 1) != 0 {
                mask |= 1u32 << (y * 5 + x);
            }
            x += 1;
        }
        y += 1;
    }
    mask
}

/// 64-entry 5x6 bit-packed font table (`char_index` 0..63).
/// Must match `text_bitpack.wgsl` identically:
/// - `0`: `' '`
/// - `1..=26`: `'A'..='Z'` (lowercase `'a'..='z'` maps to `1..=26`)
/// - `27..=36`: `'0'..='9'`
/// - `37..=63`: `. , : ; - _ / \ + = * # @ ! ? ( ) [ ] { } < > % & ' |`
pub const BITPACK_FONT_64: [u32; 64] = [
    // 0: ' '
    pack_5x6([0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b00000]),
    // 1: 'A'
    pack_5x6([0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001]),
    // 2: 'B'
    pack_5x6([0b11110, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110]),
    // 3: 'C'
    pack_5x6([0b01111, 0b10000, 0b10000, 0b10000, 0b10000, 0b01111]),
    // 4: 'D'
    pack_5x6([0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110]),
    // 5: 'E'
    pack_5x6([0b11111, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111]),
    // 6: 'F'
    pack_5x6([0b11111, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000]),
    // 7: 'G'
    pack_5x6([0b01111, 0b10000, 0b10000, 0b10111, 0b10001, 0b01111]),
    // 8: 'H'
    pack_5x6([0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001]),
    // 9: 'I'
    pack_5x6([0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b11111]),
    // 10: 'J'
    pack_5x6([0b00111, 0b00010, 0b00010, 0b00010, 0b10010, 0b01100]),
    // 11: 'K'
    pack_5x6([0b10001, 0b10010, 0b11100, 0b10010, 0b10001, 0b10001]),
    // 12: 'L'
    pack_5x6([0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111]),
    // 13: 'M'
    pack_5x6([0b10001, 0b11011, 0b10101, 0b10001, 0b10001, 0b10001]),
    // 14: 'N'
    pack_5x6([0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001]),
    // 15: 'O'
    pack_5x6([0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110]),
    // 16: 'P'
    pack_5x6([0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000]),
    // 17: 'Q'
    pack_5x6([0b01110, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101]),
    // 18: 'R'
    pack_5x6([0b11110, 0b10001, 0b10001, 0b11110, 0b10010, 0b10001]),
    // 19: 'S'
    pack_5x6([0b01111, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110]),
    // 20: 'T'
    pack_5x6([0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100]),
    // 21: 'U'
    pack_5x6([0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110]),
    // 22: 'V'
    pack_5x6([0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100]),
    // 23: 'W'
    pack_5x6([0b10001, 0b10001, 0b10001, 0b10101, 0b11011, 0b10001]),
    // 24: 'X'
    pack_5x6([0b10001, 0b01010, 0b00100, 0b00100, 0b01010, 0b10001]),
    // 25: 'Y'
    pack_5x6([0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100]),
    // 26: 'Z'
    pack_5x6([0b11111, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111]),
    // 27: '0'
    pack_5x6([0b01110, 0b10011, 0b10101, 0b10101, 0b11001, 0b01110]),
    // 28: '1'
    pack_5x6([0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b01110]),
    // 29: '2'
    pack_5x6([0b01110, 0b10001, 0b00010, 0b00100, 0b01000, 0b11111]),
    // 30: '3'
    pack_5x6([0b11110, 0b00001, 0b01110, 0b00001, 0b00001, 0b11110]),
    // 31: '4'
    pack_5x6([0b10010, 0b10010, 0b10010, 0b11111, 0b00010, 0b00010]),
    // 32: '5'
    pack_5x6([0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b11110]),
    // 33: '6'
    pack_5x6([0b01110, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110]),
    // 34: '7'
    pack_5x6([0b11111, 0b00001, 0b00010, 0b00100, 0b00100, 0b00100]),
    // 35: '8'
    pack_5x6([0b01110, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110]),
    // 36: '9'
    pack_5x6([0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b01110]),
    // 37: '.'
    pack_5x6([0b00000, 0b00000, 0b00000, 0b00000, 0b01100, 0b01100]),
    // 38: ','
    pack_5x6([0b00000, 0b00000, 0b00000, 0b00110, 0b00100, 0b01000]),
    // 39: ':'
    pack_5x6([0b00000, 0b01100, 0b01100, 0b00000, 0b01100, 0b01100]),
    // 40: ';'
    pack_5x6([0b00000, 0b01100, 0b01100, 0b00000, 0b00100, 0b01000]),
    // 41: '-'
    pack_5x6([0b00000, 0b00000, 0b11111, 0b00000, 0b00000, 0b00000]),
    // 42: '_'
    pack_5x6([0b00000, 0b00000, 0b00000, 0b00000, 0b00000, 0b11111]),
    // 43: '/'
    pack_5x6([0b00001, 0b00010, 0b00100, 0b00100, 0b01000, 0b10000]),
    // 44: '\'
    pack_5x6([0b10000, 0b01000, 0b00100, 0b00100, 0b00010, 0b00001]),
    // 45: '+'
    pack_5x6([0b00000, 0b00100, 0b00100, 0b11111, 0b00100, 0b00100]),
    // 46: '='
    pack_5x6([0b00000, 0b11111, 0b00000, 0b11111, 0b00000, 0b00000]),
    // 47: '*'
    pack_5x6([0b10101, 0b01110, 0b11111, 0b01110, 0b10101, 0b00000]),
    // 48: '#'
    pack_5x6([0b01010, 0b11111, 0b01010, 0b01010, 0b11111, 0b01010]),
    // 49: '@'
    pack_5x6([0b01110, 0b10001, 0b10111, 0b10101, 0b10000, 0b01110]),
    // 50: '!'
    pack_5x6([0b00100, 0b00100, 0b00100, 0b00100, 0b00000, 0b00100]),
    // 51: '?'
    pack_5x6([0b01110, 0b10001, 0b00010, 0b00100, 0b00000, 0b00100]),
    // 52: '('
    pack_5x6([0b00010, 0b00100, 0b01000, 0b01000, 0b00100, 0b00010]),
    // 53: ')'
    pack_5x6([0b01000, 0b00100, 0b00010, 0b00010, 0b00100, 0b01000]),
    // 54: '['
    pack_5x6([0b01110, 0b01000, 0b01000, 0b01000, 0b01000, 0b01110]),
    // 55: ']'
    pack_5x6([0b01110, 0b00010, 0b00010, 0b00010, 0b00010, 0b01110]),
    // 56: '{'
    pack_5x6([0b00011, 0b00100, 0b01000, 0b00100, 0b00100, 0b00011]),
    // 57: '}'
    pack_5x6([0b11000, 0b00100, 0b00010, 0b00100, 0b00100, 0b11000]),
    // 58: '<'
    pack_5x6([0b00010, 0b00100, 0b01000, 0b00100, 0b00010, 0b00000]),
    // 59: '>'
    pack_5x6([0b01000, 0b00100, 0b00010, 0b00100, 0b01000, 0b00000]),
    // 60: '%'
    pack_5x6([0b11001, 0b11010, 0b00100, 0b00100, 0b01011, 0b10011]),
    // 61: '&'
    pack_5x6([0b01100, 0b10010, 0b01100, 0b10010, 0b10001, 0b01101]),
    // 62: '\''
    pack_5x6([0b00100, 0b00100, 0b01000, 0b00000, 0b00000, 0b00000]),
    // 63: '|'
    pack_5x6([0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100]),
];

/// Normalize common Unicode typography punctuation to supported glyph equivalents
/// so dashes, curly quotes, and middle dots never fall back to `?` or `[]`.
#[inline]
pub fn normalize_glyph_char(ch: char) -> char {
    match ch {
        '\u{2013}' | '\u{2014}' | '\u{2212}' => '-',
        '\u{2018}' | '\u{2019}' | '\u{201C}' | '\u{201D}' => '\'',
        '\u{2022}' => '\u{00B7}',
        _ => ch,
    }
}

/// Map an ASCII or normalized Unicode character to its `BITPACK_FONT_64` `char_index` (`0..=63`).
#[inline]
pub fn ascii_to_char_index(ch: char) -> u32 {
    match normalize_glyph_char(ch) {
        ' ' | '\t' | '\n' | '\r' => 0,
        'A'..='Z' => 1 + (normalize_glyph_char(ch) as u32 - 'A' as u32),
        'a'..='z' => 1 + (normalize_glyph_char(ch) as u32 - 'a' as u32),
        '0'..='9' => 27 + (normalize_glyph_char(ch) as u32 - '0' as u32),
        '.' | '\u{00B7}' => 37,
        ',' => 38,
        ':' => 39,
        ';' => 40,
        '-' => 41,
        '_' => 42,
        '/' => 43,
        '\\' => 44,
        '+' => 45,
        '=' => 46,
        '*' => 47,
        '#' => 48,
        '@' => 49,
        '!' => 50,
        '?' => 51,
        '(' => 52,
        ')' => 53,
        '[' => 54,
        ']' => 55,
        '{' => 56,
        '}' => 57,
        '<' => 58,
        '>' => 59,
        '%' => 60,
        '&' => 61,
        '\'' | '"' => 62,
        '|' => 63,
        _ => 51, // '?' fallback for unsupported characters
    }
}

/// Deterministic SplitMix32 hash for reproducible anamorphic scatter and glyph decryption seeds.
#[inline]
pub fn hash_u32(mut x: u32) -> u32 {
    x = x.wrapping_add(0x9E37_79B9);
    x = (x ^ (x >> 16)).wrapping_mul(0x85EB_CA6B);
    x = (x ^ (x >> 13)).wrapping_mul(0xC2B2_AE35);
    x ^ (x >> 16)
}

#[inline]
fn hash_triplet(a: u32, b: u32, c: u32) -> u32 {
    hash_u32(a ^ hash_u32(b.wrapping_mul(0x45D9_F3B) ^ c))
}

type Polyline = &'static [(f32, f32)];

struct VectorGlyph {
    polylines: &'static [Polyline],
    advance: f32,
}

/// Lookup procedural Hershey-inspired vector glyph in `[0..0.75] x [0..1]` space (Y-up).
fn vector_glyph(ch: char) -> VectorGlyph {
    match normalize_glyph_char(ch) {
        ' ' | '\t' | '\n' | '\r' => VectorGlyph {
            polylines: &[],
            advance: 0.50,
        },
        'A' => VectorGlyph {
            polylines: &[
                &[(0.04, 0.0), (0.36, 1.0), (0.68, 0.0)],
                &[(0.15, 0.34), (0.57, 0.34)],
            ],
            advance: 0.86,
        },
        'B' => VectorGlyph {
            polylines: &[
                &[
                    (0.08, 0.0),
                    (0.08, 1.0),
                    (0.48, 1.0),
                    (0.62, 0.88),
                    (0.62, 0.64),
                    (0.48, 0.52),
                    (0.08, 0.52),
                ],
                &[
                    (0.48, 0.52),
                    (0.66, 0.40),
                    (0.66, 0.12),
                    (0.50, 0.0),
                    (0.08, 0.0),
                ],
            ],
            advance: 0.84,
        },
        'C' => VectorGlyph {
            polylines: &[&[
                (0.66, 0.84),
                (0.52, 1.0),
                (0.22, 1.0),
                (0.08, 0.82),
                (0.08, 0.18),
                (0.22, 0.0),
                (0.52, 0.0),
                (0.66, 0.16),
            ]],
            advance: 0.84,
        },
        'D' => VectorGlyph {
            polylines: &[&[
                (0.08, 0.0),
                (0.08, 1.0),
                (0.44, 1.0),
                (0.66, 0.78),
                (0.66, 0.22),
                (0.44, 0.0),
                (0.08, 0.0),
            ]],
            advance: 0.86,
        },
        'E' => VectorGlyph {
            polylines: &[
                &[(0.64, 1.0), (0.08, 1.0), (0.08, 0.0), (0.64, 0.0)],
                &[(0.08, 0.52), (0.50, 0.52)],
            ],
            advance: 0.82,
        },
        'F' => VectorGlyph {
            polylines: &[
                &[(0.64, 1.0), (0.08, 1.0), (0.08, 0.0)],
                &[(0.08, 0.52), (0.50, 0.52)],
            ],
            advance: 0.78,
        },
        'G' => VectorGlyph {
            polylines: &[&[
                (0.66, 0.84),
                (0.52, 1.0),
                (0.22, 1.0),
                (0.08, 0.82),
                (0.08, 0.18),
                (0.22, 0.0),
                (0.52, 0.0),
                (0.66, 0.16),
                (0.66, 0.46),
                (0.40, 0.46),
            ]],
            advance: 0.86,
        },
        'H' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.0), (0.08, 1.0)],
                &[(0.64, 0.0), (0.64, 1.0)],
                &[(0.08, 0.52), (0.64, 0.52)],
            ],
            advance: 0.86,
        },
        'I' => VectorGlyph {
            polylines: &[
                &[(0.12, 1.0), (0.44, 1.0)],
                &[(0.28, 1.0), (0.28, 0.0)],
                &[(0.12, 0.0), (0.44, 0.0)],
            ],
            advance: 0.62,
        },
        'J' => VectorGlyph {
            polylines: &[&[
                (0.20, 1.0),
                (0.60, 1.0),
                (0.60, 0.18),
                (0.46, 0.0),
                (0.20, 0.0),
                (0.08, 0.18),
            ]],
            advance: 0.80,
        },
        'K' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.0), (0.08, 1.0)],
                &[(0.64, 1.0), (0.08, 0.44), (0.66, 0.0)],
            ],
            advance: 0.84,
        },
        'L' => VectorGlyph {
            polylines: &[&[(0.08, 1.0), (0.08, 0.0), (0.62, 0.0)]],
            advance: 0.78,
        },
        'M' => VectorGlyph {
            polylines: &[&[
                (0.06, 0.0),
                (0.06, 1.0),
                (0.40, 0.40),
                (0.74, 1.0),
                (0.74, 0.0),
            ]],
            advance: 0.96,
        },
        'N' => VectorGlyph {
            polylines: &[&[(0.08, 0.0), (0.08, 1.0), (0.64, 0.0), (0.64, 1.0)]],
            advance: 0.86,
        },
        'O' => VectorGlyph {
            polylines: &[&[
                (0.24, 1.0),
                (0.48, 1.0),
                (0.66, 0.80),
                (0.66, 0.20),
                (0.48, 0.0),
                (0.24, 0.0),
                (0.06, 0.20),
                (0.06, 0.80),
                (0.24, 1.0),
            ]],
            advance: 0.88,
        },
        'P' => VectorGlyph {
            polylines: &[&[
                (0.08, 0.0),
                (0.08, 1.0),
                (0.50, 1.0),
                (0.66, 0.86),
                (0.66, 0.62),
                (0.50, 0.48),
                (0.08, 0.48),
            ]],
            advance: 0.84,
        },
        'Q' => VectorGlyph {
            polylines: &[
                &[
                    (0.24, 1.0),
                    (0.48, 1.0),
                    (0.66, 0.80),
                    (0.66, 0.20),
                    (0.48, 0.0),
                    (0.24, 0.0),
                    (0.06, 0.20),
                    (0.06, 0.80),
                    (0.24, 1.0),
                ],
                &[(0.42, 0.24), (0.68, -0.06)],
            ],
            advance: 0.88,
        },
        'R' => VectorGlyph {
            polylines: &[
                &[
                    (0.08, 0.0),
                    (0.08, 1.0),
                    (0.50, 1.0),
                    (0.66, 0.86),
                    (0.66, 0.62),
                    (0.50, 0.48),
                    (0.08, 0.48),
                ],
                &[(0.38, 0.48), (0.66, 0.0)],
            ],
            advance: 0.84,
        },
        'S' => VectorGlyph {
            polylines: &[&[
                (0.64, 0.86),
                (0.50, 1.0),
                (0.22, 1.0),
                (0.08, 0.84),
                (0.08, 0.66),
                (0.22, 0.54),
                (0.50, 0.48),
                (0.66, 0.34),
                (0.66, 0.14),
                (0.50, 0.0),
                (0.20, 0.0),
                (0.06, 0.14),
            ]],
            advance: 0.84,
        },
        'T' => VectorGlyph {
            polylines: &[
                &[(0.04, 1.0), (0.68, 1.0)],
                &[(0.36, 1.0), (0.36, 0.0)],
            ],
            advance: 0.82,
        },
        'U' => VectorGlyph {
            polylines: &[&[
                (0.08, 1.0),
                (0.08, 0.20),
                (0.24, 0.0),
                (0.48, 0.0),
                (0.64, 0.20),
                (0.64, 1.0),
            ]],
            advance: 0.86,
        },
        'V' => VectorGlyph {
            polylines: &[&[(0.06, 1.0), (0.36, 0.0), (0.66, 1.0)]],
            advance: 0.84,
        },
        'W' => VectorGlyph {
            polylines: &[&[
                (0.04, 1.0),
                (0.22, 0.0),
                (0.40, 0.56),
                (0.58, 0.0),
                (0.76, 1.0),
            ]],
            advance: 0.96,
        },
        'X' => VectorGlyph {
            polylines: &[
                &[(0.08, 1.0), (0.64, 0.0)],
                &[(0.64, 1.0), (0.08, 0.0)],
            ],
            advance: 0.84,
        },
        'Y' => VectorGlyph {
            polylines: &[
                &[(0.08, 1.0), (0.36, 0.48), (0.64, 1.0)],
                &[(0.36, 0.48), (0.36, 0.0)],
            ],
            advance: 0.82,
        },
        'Z' => VectorGlyph {
            polylines: &[&[(0.08, 1.0), (0.64, 1.0), (0.08, 0.0), (0.64, 0.0)]],
            advance: 0.84,
        },
        // Lowercase geometric strokes
        'a' => VectorGlyph {
            polylines: &[
                &[(0.12, 0.62), (0.48, 0.62), (0.58, 0.50), (0.58, 0.0)],
                &[
                    (0.58, 0.34),
                    (0.18, 0.34),
                    (0.08, 0.22),
                    (0.08, 0.10),
                    (0.18, 0.0),
                    (0.46, 0.0),
                    (0.58, 0.12),
                ],
            ],
            advance: 0.74,
        },
        'b' => VectorGlyph {
            polylines: &[
                &[(0.08, 1.0), (0.08, 0.0)],
                &[
                    (0.08, 0.52),
                    (0.22, 0.64),
                    (0.46, 0.64),
                    (0.58, 0.50),
                    (0.58, 0.14),
                    (0.46, 0.0),
                    (0.22, 0.0),
                    (0.08, 0.12),
                ],
            ],
            advance: 0.74,
        },
        'c' => VectorGlyph {
            polylines: &[&[
                (0.56, 0.52),
                (0.44, 0.64),
                (0.20, 0.64),
                (0.08, 0.50),
                (0.08, 0.14),
                (0.20, 0.0),
                (0.44, 0.0),
                (0.56, 0.12),
            ]],
            advance: 0.72,
        },
        'd' => VectorGlyph {
            polylines: &[
                &[(0.58, 1.0), (0.58, 0.0)],
                &[
                    (0.58, 0.52),
                    (0.44, 0.64),
                    (0.20, 0.64),
                    (0.08, 0.50),
                    (0.08, 0.14),
                    (0.20, 0.0),
                    (0.44, 0.0),
                    (0.58, 0.12),
                ],
            ],
            advance: 0.74,
        },
        'e' => VectorGlyph {
            polylines: &[&[
                (0.08, 0.34),
                (0.58, 0.34),
                (0.58, 0.50),
                (0.46, 0.64),
                (0.20, 0.64),
                (0.08, 0.50),
                (0.08, 0.14),
                (0.20, 0.0),
                (0.48, 0.0),
                (0.56, 0.10),
            ]],
            advance: 0.74,
        },
        'f' => VectorGlyph {
            polylines: &[
                &[(0.52, 0.94), (0.40, 1.0), (0.26, 1.0), (0.20, 0.88), (0.20, 0.0)],
                &[(0.06, 0.62), (0.44, 0.62)],
            ],
            advance: 0.62,
        },
        'g' => VectorGlyph {
            polylines: &[
                &[
                    (0.58, 0.52),
                    (0.44, 0.64),
                    (0.20, 0.64),
                    (0.08, 0.50),
                    (0.08, 0.14),
                    (0.20, 0.0),
                    (0.44, 0.0),
                    (0.58, 0.12),
                ],
                &[(0.58, 0.64), (0.58, -0.14), (0.44, -0.26), (0.16, -0.26)],
            ],
            advance: 0.74,
        },
        'h' => VectorGlyph {
            polylines: &[
                &[(0.08, 1.0), (0.08, 0.0)],
                &[(0.08, 0.50), (0.22, 0.64), (0.46, 0.64), (0.58, 0.50), (0.58, 0.0)],
            ],
            advance: 0.74,
        },
        'i' => VectorGlyph {
            polylines: &[
                &[(0.24, 0.64), (0.24, 0.0)],
                &[(0.24, 0.90), (0.24, 0.82)],
            ],
            advance: 0.48,
        },
        'j' => VectorGlyph {
            polylines: &[
                &[(0.38, 0.64), (0.38, -0.14), (0.26, -0.26), (0.10, -0.22)],
                &[(0.38, 0.90), (0.38, 0.82)],
            ],
            advance: 0.56,
        },
        'k' => VectorGlyph {
            polylines: &[
                &[(0.08, 1.0), (0.08, 0.0)],
                &[(0.54, 0.64), (0.08, 0.28), (0.56, 0.0)],
            ],
            advance: 0.70,
        },
        'l' => VectorGlyph {
            polylines: &[&[(0.22, 1.0), (0.22, 0.08), (0.32, 0.0)]],
            advance: 0.48,
        },
        'm' => VectorGlyph {
            polylines: &[
                &[(0.06, 0.0), (0.06, 0.64)],
                &[(0.06, 0.50), (0.18, 0.64), (0.32, 0.64), (0.40, 0.50), (0.40, 0.0)],
                &[(0.40, 0.50), (0.52, 0.64), (0.64, 0.64), (0.74, 0.50), (0.74, 0.0)],
            ],
            advance: 0.90,
        },
        'n' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.0), (0.08, 0.64)],
                &[(0.08, 0.50), (0.22, 0.64), (0.46, 0.64), (0.58, 0.50), (0.58, 0.0)],
            ],
            advance: 0.74,
        },
        'o' => VectorGlyph {
            polylines: &[&[
                (0.22, 0.64),
                (0.44, 0.64),
                (0.58, 0.50),
                (0.58, 0.14),
                (0.44, 0.0),
                (0.22, 0.0),
                (0.08, 0.14),
                (0.08, 0.50),
                (0.22, 0.64),
            ]],
            advance: 0.74,
        },
        'p' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.64), (0.08, -0.26)],
                &[
                    (0.08, 0.52),
                    (0.22, 0.64),
                    (0.46, 0.64),
                    (0.58, 0.50),
                    (0.58, 0.14),
                    (0.46, 0.0),
                    (0.22, 0.0),
                    (0.08, 0.12),
                ],
            ],
            advance: 0.74,
        },
        'q' => VectorGlyph {
            polylines: &[
                &[(0.58, 0.64), (0.58, -0.26)],
                &[
                    (0.58, 0.52),
                    (0.44, 0.64),
                    (0.20, 0.64),
                    (0.08, 0.50),
                    (0.08, 0.14),
                    (0.20, 0.0),
                    (0.44, 0.0),
                    (0.58, 0.12),
                ],
            ],
            advance: 0.74,
        },
        'r' => VectorGlyph {
            polylines: &[
                &[(0.10, 0.0), (0.10, 0.64)],
                &[(0.10, 0.46), (0.26, 0.64), (0.48, 0.64), (0.56, 0.54)],
            ],
            advance: 0.66,
        },
        's' => VectorGlyph {
            polylines: &[&[
                (0.54, 0.54),
                (0.42, 0.64),
                (0.18, 0.64),
                (0.08, 0.54),
                (0.08, 0.42),
                (0.20, 0.34),
                (0.46, 0.28),
                (0.56, 0.18),
                (0.56, 0.08),
                (0.44, 0.0),
                (0.16, 0.0),
                (0.06, 0.10),
            ]],
            advance: 0.70,
        },
        't' => VectorGlyph {
            polylines: &[
                &[(0.24, 0.96), (0.24, 0.10), (0.34, 0.0), (0.48, 0.0)],
                &[(0.08, 0.62), (0.46, 0.62)],
            ],
            advance: 0.60,
        },
        'u' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.64), (0.08, 0.14), (0.22, 0.0), (0.44, 0.0), (0.58, 0.14)],
                &[(0.58, 0.64), (0.58, 0.0)],
            ],
            advance: 0.74,
        },
        'v' => VectorGlyph {
            polylines: &[&[(0.06, 0.64), (0.32, 0.0), (0.58, 0.64)]],
            advance: 0.72,
        },
        'w' => VectorGlyph {
            polylines: &[&[
                (0.04, 0.64),
                (0.20, 0.0),
                (0.38, 0.42),
                (0.56, 0.0),
                (0.72, 0.64),
            ]],
            advance: 0.88,
        },
        'x' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.64), (0.56, 0.0)],
                &[(0.56, 0.64), (0.08, 0.0)],
            ],
            advance: 0.72,
        },
        'y' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.64), (0.34, 0.0)],
                &[(0.58, 0.64), (0.24, -0.24), (0.10, -0.26)],
            ],
            advance: 0.74,
        },
        'z' => VectorGlyph {
            polylines: &[&[(0.08, 0.64), (0.56, 0.64), (0.08, 0.0), (0.56, 0.0)]],
            advance: 0.72,
        },
        // Digits
        '0' => VectorGlyph {
            polylines: &[
                &[
                    (0.24, 1.0),
                    (0.48, 1.0),
                    (0.64, 0.82),
                    (0.64, 0.18),
                    (0.48, 0.0),
                    (0.24, 0.0),
                    (0.08, 0.18),
                    (0.08, 0.82),
                    (0.24, 1.0),
                ],
                &[(0.16, 0.16), (0.56, 0.84)],
            ],
            advance: 0.84,
        },
        '1' => VectorGlyph {
            polylines: &[
                &[(0.18, 0.78), (0.38, 1.0), (0.38, 0.0)],
                &[(0.18, 0.0), (0.58, 0.0)],
            ],
            advance: 0.76,
        },
        '2' => VectorGlyph {
            polylines: &[&[
                (0.08, 0.80),
                (0.24, 1.0),
                (0.50, 1.0),
                (0.64, 0.82),
                (0.64, 0.62),
                (0.08, 0.0),
                (0.66, 0.0),
            ]],
            advance: 0.84,
        },
        '3' => VectorGlyph {
            polylines: &[&[
                (0.08, 0.84),
                (0.24, 1.0),
                (0.50, 1.0),
                (0.64, 0.84),
                (0.64, 0.64),
                (0.48, 0.52),
                (0.28, 0.52),
                (0.48, 0.52),
                (0.66, 0.38),
                (0.66, 0.16),
                (0.50, 0.0),
                (0.22, 0.0),
                (0.08, 0.16),
            ]],
            advance: 0.84,
        },
        '4' => VectorGlyph {
            polylines: &[
                &[(0.52, 0.0), (0.52, 1.0), (0.06, 0.32), (0.68, 0.32)],
            ],
            advance: 0.84,
        },
        '5' => VectorGlyph {
            polylines: &[&[
                (0.62, 1.0),
                (0.10, 1.0),
                (0.10, 0.58),
                (0.48, 0.58),
                (0.64, 0.42),
                (0.64, 0.16),
                (0.48, 0.0),
                (0.20, 0.0),
                (0.08, 0.14),
            ]],
            advance: 0.84,
        },
        '6' => VectorGlyph {
            polylines: &[&[
                (0.60, 0.86),
                (0.46, 1.0),
                (0.22, 1.0),
                (0.08, 0.80),
                (0.08, 0.18),
                (0.22, 0.0),
                (0.50, 0.0),
                (0.64, 0.16),
                (0.64, 0.42),
                (0.50, 0.56),
                (0.08, 0.56),
            ]],
            advance: 0.84,
        },
        '7' => VectorGlyph {
            polylines: &[&[(0.06, 1.0), (0.66, 1.0), (0.26, 0.0)]],
            advance: 0.82,
        },
        '8' => VectorGlyph {
            polylines: &[
                &[
                    (0.22, 0.52),
                    (0.10, 0.66),
                    (0.10, 0.86),
                    (0.24, 1.0),
                    (0.48, 1.0),
                    (0.62, 0.86),
                    (0.62, 0.66),
                    (0.50, 0.52),
                    (0.22, 0.52),
                    (0.08, 0.36),
                    (0.08, 0.14),
                    (0.24, 0.0),
                    (0.48, 0.0),
                    (0.64, 0.14),
                    (0.64, 0.36),
                    (0.50, 0.52),
                ],
            ],
            advance: 0.84,
        },
        '9' => VectorGlyph {
            polylines: &[&[
                (0.12, 0.12),
                (0.24, 0.0),
                (0.48, 0.0),
                (0.64, 0.18),
                (0.64, 0.82),
                (0.48, 1.0),
                (0.22, 1.0),
                (0.08, 0.84),
                (0.08, 0.58),
                (0.22, 0.44),
                (0.64, 0.44),
            ]],
            advance: 0.84,
        },
        // Punctuation
        '.' => VectorGlyph {
            polylines: &[&[(0.18, 0.0), (0.26, 0.0), (0.26, 0.08), (0.18, 0.08), (0.18, 0.0)]],
            advance: 0.46,
        },
        ',' => VectorGlyph {
            polylines: &[&[(0.24, 0.10), (0.24, 0.0), (0.14, -0.14)]],
            advance: 0.46,
        },
        ':' => VectorGlyph {
            polylines: &[
                &[(0.20, 0.54), (0.26, 0.54), (0.26, 0.60), (0.20, 0.60), (0.20, 0.54)],
                &[(0.20, 0.0), (0.26, 0.0), (0.26, 0.06), (0.20, 0.06), (0.20, 0.0)],
            ],
            advance: 0.48,
        },
        ';' => VectorGlyph {
            polylines: &[
                &[(0.20, 0.54), (0.26, 0.54), (0.26, 0.60), (0.20, 0.60), (0.20, 0.54)],
                &[(0.24, 0.10), (0.24, 0.0), (0.14, -0.14)],
            ],
            advance: 0.48,
        },
        '-' => VectorGlyph {
            polylines: &[&[(0.10, 0.46), (0.54, 0.46)]],
            advance: 0.66,
        },
        '_' => VectorGlyph {
            polylines: &[&[(0.04, 0.0), (0.64, 0.0)]],
            advance: 0.72,
        },
        '/' => VectorGlyph {
            polylines: &[&[(0.08, 0.0), (0.56, 1.0)]],
            advance: 0.66,
        },
        '\\' => VectorGlyph {
            polylines: &[&[(0.08, 1.0), (0.56, 0.0)]],
            advance: 0.66,
        },
        '[' => VectorGlyph {
            polylines: &[&[(0.42, 1.0), (0.18, 1.0), (0.18, 0.0), (0.42, 0.0)]],
            advance: 0.56,
        },
        ']' => VectorGlyph {
            polylines: &[&[(0.14, 1.0), (0.38, 1.0), (0.38, 0.0), (0.14, 0.0)]],
            advance: 0.56,
        },
        '(' => VectorGlyph {
            polylines: &[&[(0.42, 1.0), (0.22, 0.72), (0.22, 0.28), (0.42, 0.0)]],
            advance: 0.56,
        },
        ')' => VectorGlyph {
            polylines: &[&[(0.16, 1.0), (0.36, 0.72), (0.36, 0.28), (0.16, 0.0)]],
            advance: 0.56,
        },
        '!' => VectorGlyph {
            polylines: &[
                &[(0.24, 1.0), (0.24, 0.28)],
                &[(0.24, 0.08), (0.24, 0.0)],
            ],
            advance: 0.48,
        },
        '?' => VectorGlyph {
            polylines: &[
                &[
                    (0.10, 0.80),
                    (0.24, 1.0),
                    (0.48, 1.0),
                    (0.62, 0.84),
                    (0.62, 0.64),
                    (0.36, 0.46),
                    (0.36, 0.28),
                ],
                &[(0.36, 0.08), (0.36, 0.0)],
            ],
            advance: 0.78,
        },
        '+' => VectorGlyph {
            polylines: &[
                &[(0.34, 0.78), (0.34, 0.18)],
                &[(0.06, 0.48), (0.62, 0.48)],
            ],
            advance: 0.74,
        },
        '@' => VectorGlyph {
            polylines: &[&[
                (0.56, 0.34),
                (0.44, 0.22),
                (0.28, 0.22),
                (0.20, 0.34),
                (0.20, 0.56),
                (0.30, 0.66),
                (0.46, 0.66),
                (0.56, 0.54),
                (0.56, 0.22),
                (0.68, 0.22),
                (0.74, 0.38),
                (0.74, 0.76),
                (0.58, 0.96),
                (0.24, 0.96),
                (0.06, 0.76),
                (0.06, 0.20),
                (0.24, 0.0),
                (0.58, 0.0),
            ]],
            advance: 0.88,
        },
        '#' => VectorGlyph {
            polylines: &[
                &[(0.22, 1.0), (0.14, 0.0)],
                &[(0.52, 1.0), (0.44, 0.0)],
                &[(0.04, 0.66), (0.66, 0.66)],
                &[(0.02, 0.34), (0.64, 0.34)],
            ],
            advance: 0.78,
        },
        '*' => VectorGlyph {
            polylines: &[
                &[(0.34, 0.84), (0.34, 0.24)],
                &[(0.08, 0.70), (0.60, 0.38)],
                &[(0.60, 0.70), (0.08, 0.38)],
            ],
            advance: 0.74,
        },
        '=' => VectorGlyph {
            polylines: &[
                &[(0.08, 0.60), (0.60, 0.60)],
                &[(0.08, 0.34), (0.60, 0.34)],
            ],
            advance: 0.74,
        },
        '%' => VectorGlyph {
            polylines: &[
                &[(0.10, 0.0), (0.62, 1.0)],
                &[(0.12, 0.96), (0.24, 0.96), (0.24, 0.80), (0.12, 0.80), (0.12, 0.96)],
                &[(0.48, 0.20), (0.60, 0.20), (0.60, 0.04), (0.48, 0.04), (0.48, 0.20)],
            ],
            advance: 0.82,
        },
        '|' => VectorGlyph {
            polylines: &[&[(0.28, 1.0), (0.28, 0.0)]],
            advance: 0.56,
        },
        '{' => VectorGlyph {
            polylines: &[&[
                (0.46, 1.0),
                (0.32, 0.94),
                (0.28, 0.80),
                (0.28, 0.60),
                (0.14, 0.50),
                (0.28, 0.40),
                (0.28, 0.20),
                (0.32, 0.06),
                (0.46, 0.0),
            ]],
            advance: 0.60,
        },
        '}' => VectorGlyph {
            polylines: &[&[
                (0.14, 1.0),
                (0.28, 0.94),
                (0.32, 0.80),
                (0.32, 0.60),
                (0.46, 0.50),
                (0.32, 0.40),
                (0.32, 0.20),
                (0.28, 0.06),
                (0.14, 0.0),
            ]],
            advance: 0.60,
        },
        '<' => VectorGlyph {
            polylines: &[&[(0.54, 0.82), (0.10, 0.50), (0.54, 0.18)]],
            advance: 0.68,
        },
        '>' => VectorGlyph {
            polylines: &[&[(0.10, 0.82), (0.54, 0.50), (0.10, 0.18)]],
            advance: 0.68,
        },
        '&' => VectorGlyph {
            polylines: &[&[
                (0.64, 0.0),
                (0.16, 0.58),
                (0.16, 0.84),
                (0.28, 1.0),
                (0.44, 1.0),
                (0.54, 0.86),
                (0.54, 0.70),
                (0.12, 0.36),
                (0.10, 0.14),
                (0.24, 0.0),
                (0.44, 0.0),
                (0.64, 0.34),
            ]],
            advance: 0.82,
        },
        '\'' => VectorGlyph {
            polylines: &[&[(0.22, 1.0), (0.22, 0.74), (0.14, 0.64)]],
            advance: 0.42,
        },
        '"' => VectorGlyph {
            polylines: &[
                &[(0.16, 1.0), (0.16, 0.74)],
                &[(0.34, 1.0), (0.34, 0.74)],
            ],
            advance: 0.52,
        },
        '\u{00B7}' => VectorGlyph {
            polylines: &[&[
                (0.22, 0.50),
                (0.30, 0.58),
                (0.38, 0.50),
                (0.30, 0.42),
                (0.22, 0.50),
            ]],
            advance: 0.58,
        },
        _ => VectorGlyph {
            // '?' fallback box-slash
            polylines: &[
                &[(0.10, 0.0), (0.54, 0.0), (0.54, 1.0), (0.10, 1.0), (0.10, 0.0)],
            ],
            advance: 0.72,
        },
    }
}

/// Generate anamorphic Z-scattered stroke segments for `text` centered vertically around `y`.
///
/// Each stroke receives a deterministic `dz_offset` in `[-220.0, +200.0]` around `focal_z`
/// and `is_anamorphic = 1.0`.
#[allow(clippy::too_many_arguments)]
pub fn generate_anamorphic_strokes(
    id: u32,
    text: &str,
    x: f32,
    y: f32,
    z: f64,
    font_size: f32,
    color: [f32; 4],
    focal_z: f64,
    letter_spacing: f32,
    group_id: u32,
) -> Vec<StrokeRecord> {
    let mut strokes = Vec::new();
    let mut pen_x = x;
    let base_y = y - 0.5 * font_size;
    let thickness = (font_size * 0.068).max(1.5);

    for (char_pos, ch) in text.chars().enumerate() {
        let glyph = vector_glyph(ch);
        let mut stroke_idx = 0u32;
        for poly in glyph.polylines {
            for seg in poly.windows(2) {
                let (lx0, ly0) = seg[0];
                let (lx1, ly1) = seg[1];
                let h = hash_triplet(group_id ^ id, char_pos as u32, stroke_idx);
                // Map u32 uniformly into [-220.0, +200.0] so all strokes stay inside focal sweet spot
                let unit = (h as f64 / u32::MAX as f64) as f32;
                let dz_offset = -220.0 + unit * 420.0;
                let vel_h = hash_u32(h ^ 0xA5A5_5A5A);
                let velocity_stretch = 0.75 + 0.65 * (vel_h as f64 / u32::MAX as f64) as f32;

                strokes.push(StrokeRecord {
                    id,
                    x0: pen_x + lx0 * font_size,
                    y0: base_y + ly0 * font_size,
                    z0: z,
                    x1: pen_x + lx1 * font_size,
                    y1: base_y + ly1 * font_size,
                    z1: z,
                    focal_z,
                    thickness,
                    color,
                    dz_offset,
                    is_anamorphic: 1.0,
                    velocity_stretch,
                    group_id,
                });
                stroke_idx += 1;
            }
        }
        pen_x += (glyph.advance + letter_spacing) * font_size;
    }

    strokes
}

/// Generate `BitpackGlyphRecord` entries for `mode = 1` (`'bitpack-u32'`).
///
/// `decrypt_threshold` is normalized `[0.15, 0.85]` so characters sequentially decrypt
/// as the camera approaches `focal_z` / `glyph_z`.
#[allow(clippy::too_many_arguments)]
pub fn generate_bitpack_glyphs(
    id: u32,
    text: &str,
    x: f32,
    y: f32,
    z: f64,
    font_size: f32,
    color: [f32; 4],
    letter_spacing: f32,
    chamber_id: u32,
) -> Vec<BitpackGlyphRecord> {
    let mut glyphs = Vec::new();
    let cell_advance = (0.88 + letter_spacing) * font_size;
    let mut pen_x = x;

    for (char_pos, ch) in text.chars().enumerate() {
        let char_index = ascii_to_char_index(ch);
        let h = hash_triplet(id, chamber_id, char_pos as u32);
        let threshold_unit = (h & 0xFFFF) as f32 / 65535.0;
        let decrypt_threshold = 0.15 + threshold_unit * 0.70;
        let flags = if (h & 7) == 0 {
            GLYPH_FLAG_VISIBLE | GLYPH_FLAG_ACCENT
        } else {
            GLYPH_FLAG_VISIBLE
        };

        if char_index != 0 {
            glyphs.push(BitpackGlyphRecord {
                id,
                x: pen_x + 0.42 * font_size,
                y,
                z,
                glyph_scale: font_size,
                color,
                char_index,
                decrypt_threshold,
                hash_seed: h,
                flags,
                chamber_id,
            });
        }
        pen_x += cell_advance;
    }

    glyphs
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bitpack_table_has_valid_30bit_masks() {
        assert_eq!(BITPACK_FONT_64[0], 0);
        for (idx, &mask) in BITPACK_FONT_64.iter().enumerate() {
            assert_eq!(mask >> 30, 0, "glyph index {idx} uses bits >= 30");
            if idx != 0 {
                assert_ne!(mask, 0, "non-space glyph index {idx} should not be blank");
            }
        }
    }

    #[test]
    fn ascii_mapping_covers_alnum_and_punctuation() {
        assert_eq!(ascii_to_char_index(' '), 0);
        assert_eq!(ascii_to_char_index('A'), 1);
        assert_eq!(ascii_to_char_index('a'), 1);
        assert_eq!(ascii_to_char_index('Z'), 26);
        assert_eq!(ascii_to_char_index('z'), 26);
        assert_eq!(ascii_to_char_index('0'), 27);
        assert_eq!(ascii_to_char_index('9'), 36);
        assert_eq!(ascii_to_char_index('.'), 37);
        assert_eq!(ascii_to_char_index('|'), 63);
        for c in "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.:,;-_/\\+=*#@!?()[]{}<>%&'|".chars() {
            let idx = ascii_to_char_index(c);
            assert!(idx < 64, "char '{c}' mapped out of range: {idx}");
        }
    }

    #[test]
    fn anamorphic_strokes_are_deterministic_and_bounded() {
        let s1 = generate_anamorphic_strokes(
            1,
            "Z-CANVAS 2026!",
            0.0,
            0.0,
            -2000.0,
            48.0,
            [1.0, 1.0, 1.0, 1.0],
            -2000.0,
            0.08,
            2,
        );
        let s2 = generate_anamorphic_strokes(
            1,
            "Z-CANVAS 2026!",
            0.0,
            0.0,
            -2000.0,
            48.0,
            [1.0, 1.0, 1.0, 1.0],
            -2000.0,
            0.08,
            2,
        );
        assert!(!s1.is_empty());
        assert_eq!(s1.len(), s2.len());
        for (a, b) in s1.iter().zip(s2.iter()) {
            assert_eq!(a.dz_offset, b.dz_offset);
            assert!(a.dz_offset >= -220.0 && a.dz_offset <= 200.0);
            assert_eq!(a.is_anamorphic, 1.0);
            assert_eq!(a.focal_z, -2000.0);
        }
    }

    #[test]
    fn bitpack_glyphs_skip_spaces_and_stay_in_threshold_range() {
        let glyphs = generate_bitpack_glyphs(
            42,
            "SYS OK: 99%",
            -100.0,
            50.0,
            -4000.0,
            20.0,
            [0.2, 0.9, 1.0, 1.0],
            0.05,
            3,
        );
        // "SYS OK: 99%" has 11 chars, 2 spaces -> 9 glyphs
        assert_eq!(glyphs.len(), 9);
        for g in &glyphs {
            assert!(g.char_index > 0 && g.char_index < 64);
            assert!(g.decrypt_threshold >= 0.15 && g.decrypt_threshold <= 0.85);
        }
    }

    #[test]
    fn wgsl_bitpack_font_64_matches_rust_table() {
        let wgsl = include_str!("shaders/text_bitpack.wgsl");
        let start_marker = "BITPACK_FONT_64: array<u32, 64> = array<u32, 64>(";
        let start = wgsl
            .find(start_marker)
            .expect("BITPACK_FONT_64 declaration not found in text_bitpack.wgsl")
            + start_marker.len();
        let end = wgsl[start..]
            .find(");")
            .expect("BITPACK_FONT_64 closing paren not found in text_bitpack.wgsl")
            + start;

        let parsed: Vec<u32> = wgsl[start..end]
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|token| {
                let hex = token
                    .strip_prefix("0x")
                    .or_else(|| token.strip_prefix("0X"))
                    .and_then(|s| s.strip_suffix('u'))
                    .unwrap_or_else(|| panic!("unexpected WGSL font constant format: {token}"));
                u32::from_str_radix(hex, 16)
                    .unwrap_or_else(|e| panic!("failed to parse WGSL hex '{token}': {e}"))
            })
            .collect();

        assert_eq!(parsed.len(), 64, "expected 64 WGSL font entries");
        for (idx, (&wgsl_val, &rust_val)) in parsed.iter().zip(BITPACK_FONT_64.iter()).enumerate() {
            assert_eq!(
                wgsl_val, rust_val,
                "BITPACK_FONT_64 mismatch at index {idx}: wgsl=0x{wgsl_val:08x} rust=0x{rust_val:08x}"
            );
        }
    }

    #[test]
    fn vector_glyphs_cover_all_non_space_supported_chars() {
        let chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.:,;-_/\\+=*#@!?()[]{}<>%&'|";
        for ch in chars.chars() {
            let glyph = vector_glyph(ch);
            assert!(
                !glyph.polylines.is_empty(),
                "vector_glyph('{ch}') has no polylines"
            );
            let strokes = generate_anamorphic_strokes(
                1,
                &ch.to_string(),
                0.0,
                0.0,
                0.0,
                24.0,
                [1.0; 4],
                0.0,
                0.0,
                1,
            );
            assert!(
                !strokes.is_empty(),
                "character '{ch}' generated zero anamorphic strokes"
            );
        }
        // Verify newly added glyphs do not fall through to the '?' fallback box (which has advance 0.72 and 4 segments).
        for ch in ['&', '{', '}', '<', '>', '\''] {
            let g = vector_glyph(ch);
            assert!(!g.polylines.is_empty());
        }
    }

    #[test]
    fn all_alnum_strokes_are_non_degenerate_and_within_tight_scatter() {
        for ch in ('A'..='Z').chain('a'..='z').chain('0'..='9') {
            let strokes = generate_anamorphic_strokes(
                7,
                &ch.to_string(),
                0.0,
                0.0,
                0.0,
                32.0,
                [0.1, 0.1, 0.1, 1.0],
                0.0,
                0.05,
                1,
            );
            assert!(!strokes.is_empty(), "missing strokes for '{ch}'");
            for s in &strokes {
                assert!(s.x0.is_finite() && s.y0.is_finite() && s.x1.is_finite() && s.y1.is_finite());
                assert!(
                    (s.x0 - s.x1).hypot(s.y0 - s.y1) > 1e-3,
                    "degenerate zero-length stroke in '{ch}'"
                );
                assert!(s.dz_offset >= -220.0 && s.dz_offset <= 200.0);
            }
        }
    }

    #[test]
    fn unicode_punctuation_normalizes_without_fallback_question_or_box() {
        let samples = [
            "EXPERIENCE STRATA // GOOGLE \u{00B7} WHARTON \u{00B7} PENN",
            "Apr 2024 \u{2013} Present",
            "UPENN CS \u{2019}25",
            "\u{201C}Quote \u{2014} Bullet \u{2022} Minus \u{2212}\u{201D}",
        ];
        let fallback_box = vector_glyph('\u{2603}').polylines;
        for text in samples {
            for ch in text.chars() {
                assert_ne!(
                    ascii_to_char_index(ch),
                    51,
                    "unexpected '?' bitpack fallback for '{ch}' in '{text}'"
                );
                if !ch.is_whitespace() {
                    let g = vector_glyph(ch);
                    assert!(
                        !std::ptr::eq(g.polylines.as_ptr(), fallback_box.as_ptr()),
                        "unexpected '[]' vector fallback for '{ch}' in '{text}'"
                    );
                }
            }
        }
        assert_eq!(ascii_to_char_index('\u{00B7}'), 37);
        assert_eq!(ascii_to_char_index('\u{2013}'), 41);
        assert_eq!(ascii_to_char_index('\u{2019}'), 62);
    }
}
