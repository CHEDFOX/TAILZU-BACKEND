/**
 * THE CRAFTS: HOW EACH KIND OF CREATION IS DONE BY THE PEOPLE WHO DO IT FOR A LIVING.
 *
 * "A picture" is not one job. A logo, a product photograph and a film poster are three trades with three sets of decisions, and a model
 * told only "make a picture" makes the average of all of them. So each discipline this bot is asked for has a page here: how to know it,
 * the decisions its professionals make before they start (with the choice they usually make and why), what ruins it, and what a finished
 * one must show. The model that understands a request (understand.ts) is shown the pages for its kind and reasons with them; whoever makes
 * the thing afterwards is told only the one page that applies (tell.ts), so a prompt carries one trade's knowledge, not thirty-four.
 *
 * A request that is none of these is "open": it has no page, and the same questions every page answers are asked of it directly (OPEN).
 * So nothing is ever refused, or forced into the nearest trade, for not being on this list.
 *
 * Written for what these makers can do. A page never asks for what the tools do badly (TOOLS says what that is, per kind) and prefers
 * the way of doing a job that they do well.
 *
 * Pure data. Internal: a person is shown a craft's `name` at most, never its page.
 */
import type { Kind } from "./types.js";

export interface Craft {
  id: string;
  kind: Kind;
  /** What a person would call it. */
  name: string;
  /** How to know a request is this. */
  when: string;
  /** The decisions, each with what a professional usually chooses and why. */
  decide: readonly string[];
  /** What ruins it. */
  avoid: string;
  /** What a finished one shows, as checks an eye can make. */
  shows: readonly string[];
}

/** What each kind's makers do badly and do well: the ground every idea has to stand on. Said to the understanding model, per kind. */
export const TOOLS: Record<Kind, string> = {
  picture:
    "Made by an image model from a written brief, with reference photos when the person gave them. It does well: one clear subject, light, "
    + "material, mood, a few words of text on the models that spell, a face kept from a reference. It does badly: long text and small print, "
    + "exact counts above five, small faces in a crowd, precise diagrams and maps, a brand's real logo it was not given, the same person "
    + "twice without a reference.",
  film:
    "Each shot is drawn as a still and animated from it for 2 to 15 seconds by a video model, then cut together with voice, sound and music. "
    + "It does well: one action per shot, a single person, a product, weather, light, camera moves, atmosphere, a face kept the same by a "
    + "reference sheet. It does badly: two people touching, fine hand work in close-up, more than a few readable words, fast choreography, "
    + "two actions in one shot, long unbroken takes, exact lip-sync on a wide shot.",
  scene:
    "Built in Blender from shapes described as data, lit and rendered with a real path tracer, and kept as a file to take away. It does well: "
    + "hard surfaces, products, turned and extruded forms, sets and rooms, landscapes, thousands of copies by formula, rigid things falling "
    + "and cloth draping, true reflections, glass, depth of field, exact dimensions, the person's own models and images. It does badly: hair "
    + "and fur, flowing liquid, smoke and fire, walking or talking characters, realistic human faces, anything organic that needs sculpting.",
};

const c = (kind: Kind, id: string, name: string, when: string, decide: string[], avoid: string, shows: string[]): Craft => ({ id, kind, name, when, decide, avoid, shows });

export const CRAFTS: readonly Craft[] = [
  // ---- pictures ---------------------------------------------------------------------------------------------------------------------
  c("picture", "product-shot", "Product photograph",
    "one product shown to be wanted or bought: a listing, a catalogue, an ad's hero image",
    [
      "The one feature that sells it (the finish, the scale, what is inside) and the angle that shows it: three-quarter from slightly above for most things, straight on for a label, low for stature.",
      "Clean or in a life: a plain surface and sweep when it must read at thumbnail size or sit in a shop grid; a real setting with two or three props when it sells a feeling. Props smaller, duller and fewer than the product.",
      "The light as a shape on the material: one large soft source for matte, a long strip reflection for glass and metal, a rim to lift it from the ground.",
      "A long lens (85 to 100mm) so the shape is true; everything that matters sharp.",
      "Where words or a price will sit later: leave that side empty.",
    ],
    "The product redesigned, a label rewritten or misspelled, a second product competing, a dramatic angle that hides what it is.",
    ["the product is the first thing the eye lands on", "its shape, colour and label are as the person gave them", "its material reads as what it is"]),
  c("picture", "poster", "Poster or key art",
    "one image that announces a film, an event, a sale or a launch, with words on it",
    [
      "One idea a passer-by gets in a second: a single image carrying the promise, not a collage of everything in it.",
      "The hierarchy, decided before the picture: what is read first (title or offer), second (date, place, price), last (small print). Three levels at most.",
      "Where the words live: a calm, low-detail area of the image built for them, with contrast enough to read from across a room.",
      "The fewest words that do the job, exactly as the person gave them, in their language; type that suits the tone (condensed sans for urgency, serif for prestige, hand lettering for warmth).",
      "A palette of two or three colours, one of them for the thing that must be seen.",
    ],
    "Text over a busy area, more words than a glance reads, four fonts, the title smaller than the decoration.",
    ["every word asked for is there, spelled exactly, and readable", "the title or offer is read before anything else", "one image, one idea"]),
  c("picture", "logo", "Logo or mark",
    "a mark for a name: a business, a channel, a product, a team",
    [
      "What the name should be remembered for, in one word, and one visual idea that says it: a letterform, a simple object, a shape with a second meaning.",
      "Wordmark, symbol, or both: a wordmark when the name is short and new; a symbol beside it when it must work as an app icon or a stamp.",
      "It must hold at 16 pixels and in one colour: flat shapes, few of them, no gradients, shadows, textures or thin lines.",
      "One or two colours chosen for the trade and for contrast on white and on black.",
      "Plain background, centred, generous margin: it is a file to place on things, not a scene.",
    ],
    "A drawing with detail, a mock-up on a wall or a card instead of the mark, clip-art, effects, the name misspelled, more than one idea.",
    ["the name is spelled exactly", "it would still read as a small one-colour stamp", "it is the mark alone on a plain ground"]),
  c("picture", "portrait", "Portrait",
    "a picture of a person that is about that person: a profile photo, a headshot, an author picture, a character",
    [
      "What they should come across as (trusted, bold, warm) and the expression and posture that show it.",
      "How close: head and shoulders for a profile picture, waist up when hands or clothes say something, wider only when the place is part of who they are.",
      "Flattering light for a face: soft key at 45 degrees a little above eye level, gentle fill, a catchlight in the eyes; harder and from the side only for drama.",
      "An 85mm look, eyes sharp, the background two stops quieter than the face and saying one thing about them.",
      "When it is their own photo or their cast, the face stays theirs: same features, age and skin; change the light, the clothes, the place.",
    ],
    "Waxy skin, a face changed from the reference, hands near the face, a background that competes, eyes not in focus.",
    ["the eyes are sharp and the face is the first thing seen", "when a reference was given, it is recognisably the same person", "the expression fits what they should come across as"]),
  c("picture", "food", "Food photograph",
    "a dish, a drink or a menu item shown to make someone hungry",
    [
      "The moment of appetite: steam rising, a pour caught, a cut face, a bite taken, gloss on a sauce.",
      "The angle by the food's shape: overhead for flat things (pizza, a thali, a spread), 45 degrees for plated dishes, eye level for stacks and glasses.",
      "Light from behind or the side, soft, so texture and steam show; never flat from the front.",
      "A surface and two or three props from the food's own world (raw ingredients, the cloth, the hand that serves it), in colours that set the dish off.",
      "The dish as that cuisine really serves it: the right vessel, garnish and portion.",
    ],
    "Plastic-looking food, wrong ingredients for the dish, clutter, cold blue light, a portion no kitchen would send out.",
    ["it is recognisably the dish named, served the way that cuisine serves it", "there is a sign of freshness: steam, gloss, a pour, a cut", "the dish is the brightest and sharpest thing in frame"]),
  c("picture", "fashion", "Fashion or apparel",
    "clothing, jewellery or an accessory shown worn, or laid out, to be wanted",
    [
      "What is being sold (the garment, not the model) and the pose that shows its cut, drape and detail.",
      "Catalogue or editorial: plain ground, full garment, even light for a listing; a place, an attitude and a stronger light for a campaign.",
      "The whole item in frame at least once: full length for a dress, the wrist and hand for a watch, the neck and collarbone for a necklace.",
      "Fabric must read: side light for texture, a little movement for flow, true colour.",
      "A model who suits who buys it; styling that does not compete with the piece.",
    ],
    "The garment cropped or redesigned, colour shifted, pattern changed from the reference, a pose that hides it, hands badly drawn near jewellery.",
    ["the item is whole, in true colour, and the first thing seen", "its fabric or material reads", "when a reference was given, the pattern and cut match it"]),
  c("picture", "space", "Interior or architecture",
    "a room, a building or a property shown to be understood or wanted: real estate, a design proposal, a venue",
    [
      "What the space offers (light, room, calm, grandeur) and the one view that shows it: usually from a corner or a doorway, at standing eye height or a little lower.",
      "Verticals vertical: a level camera, a wide but honest lens (24 to 28mm), nothing stretched at the edges.",
      "Daylight as the key, from the windows, with the room's own lamps on for warmth; dusk for an exterior with lit windows.",
      "Dressed, not cluttered: a few things that say who lives or works there.",
      "A path for the eye: a foreground edge, the main space, something lit at the far end.",
    ],
    "Leaning walls, impossible geometry, windows blown to white with a black room, furniture out of scale, a lens so wide the room lies.",
    ["vertical lines are vertical", "the room's size and layout can be understood", "the light has a believable source"]),
  c("picture", "illustration", "Illustration or concept art",
    "a drawn or painted image: a character, a scene from a story, a book cover, concept art, a sticker",
    [
      "The medium and its rules, chosen once and kept: flat vector, gouache, ink and wash, cel animation, 3D toon. One, not a blend.",
      "The moment that tells the most: the instant before or after the action, with a clear silhouette for the main figure.",
      "A limited palette (four or five colours) with one accent where the eye should go.",
      "How much world: a character sheet wants a plain ground and the whole figure; a scene wants foreground, subject and background at three depths.",
      "The age and taste of who it is for: rounder and brighter for children, more texture and restraint for adults.",
    ],
    "A photograph with a filter, two styles mixed, a muddy palette, a silhouette that does not read, a named living artist's style.",
    ["it is in one consistent medium", "the main figure reads as a silhouette", "the palette is limited and the accent is on the subject"]),
  c("picture", "thumbnail", "Thumbnail or cover",
    "the small picture that must win a tap: a video thumbnail, a podcast cover, a channel banner",
    [
      "It is seen at the size of a thumb beside ten others: one subject, big, with a clean edge against the background.",
      "A face with a readable emotion when a person is involved; a single striking object when not.",
      "Three or four words at most, huge, in the person's own words, never repeating the title beside it.",
      "High contrast and two or three saturated colours; a complementary background to the subject.",
      "Keep the bottom-right corner clear, where players put the time.",
    ],
    "Small text, many subjects, a mid-grey image, detail that vanishes when shrunk, words covering the face.",
    ["shrunk to a thumb, the subject and the words still read", "there are four words or fewer", "the subject stands off the background"]),
  c("picture", "social-post", "Announcement or greeting",
    "a picture that carries a message: a sale, an opening, a quote, an invitation, a festival greeting",
    [
      "The message first: who is telling whom what, and the one line that must be read.",
      "The words exactly as given, in their language and script, with the facts (date, time, place, price) complete and correct.",
      "Picture or pattern behind the words that belongs to the occasion (the festival's own colours and motifs, the shop's own product), kept quiet where the words sit.",
      "The shape of where it goes: square or 4:5 for a feed, 9:16 for a story or a status, with margins safe from the interface.",
      "A tone that fits the sender: a family invitation is not a nightclub flyer.",
    ],
    "A date or a name changed, a festival's symbols mixed up with another's, text into the edges, decoration louder than the message.",
    ["every fact given is there and correct", "the main line is read first", "the motifs belong to the occasion named"]),
  c("picture", "infographic", "Diagram or explainer picture",
    "a picture that explains: how a thing works, steps, a comparison, a labelled drawing",
    [
      "The one thing to be understood, and the fewest parts that explain it: three to five, never more than seven.",
      "A reading order the eye follows without being told: left to right or top to bottom, one arrow style.",
      "Simple flat drawings of each part, the same style and weight, on a plain ground.",
      "Labels of one to three words, few, large; numbers only as the person gave them.",
      "One accent colour for what matters; everything else neutral.",
    ],
    "Invented figures, long sentences in the image, parts that do not connect, decoration, a chart with made-up data.",
    ["the parts and their order can be followed", "every label is short, spelled right and readable", "no number appears that the person did not give"]),
  c("picture", "edit", "Change to their photo",
    "a photo the person sent, to be changed: a new background, a thing removed, the light fixed, a different outfit",
    [
      "Exactly what changes and, said just as firmly, what must not: the face, the product, the people, the framing.",
      "The smallest change that does it; the rest of the photo untouched, at its own quality and grain.",
      "The new part lit from the same direction and with the same colour as the old, with matching shadow and focus.",
      "Edges: hair, glass and fingers are where an edit shows; keep them from the original.",
      "The same shape and crop as the original unless they asked otherwise.",
    ],
    "A face that drifts, the whole photo redrawn, light on the new part from the wrong side, a changed crop nobody asked for.",
    ["what they asked to change has changed", "everything else is as it was in their photo", "the new part's light and shadow match the old"]),

  // ---- films ------------------------------------------------------------------------------------------------------------------------
  c("film", "ad", "Advertisement",
    "a film that sells a thing, a place or a service",
    [
      "One promise, said as what the buyer gets, and the single image that proves it.",
      "A hook in the first two seconds that belongs to the product: a problem, a strange image, a question. Not a logo.",
      "A shape: problem then relief, or desire then the thing, or a demonstration. Three beats, no more.",
      "The product seen clearly, used by one person, at least twice; its name and what to do next at the end, in a few words, held long enough to read.",
      "Who is watching and where: closer sizes, centre-weighted frames and readable-without-sound for a phone.",
    ],
    "A story where the product arrives late, claims the person did not make, three messages, a crowd of characters, a wall of end text.",
    ["what is being sold is plain within the first shots", "the product is seen clearly at least twice", "the last shot holds the name or what to do next"]),
  c("film", "product-film", "Product film",
    "the thing itself, looked at: it turns, opens, pours, catches the light; no story",
    [
      "The three things worth seeing about it (a material, a mechanism, a detail) and a shot for each.",
      "A dark or plain stage and one motivated light that moves over the surface; reflections as long clean shapes.",
      "Slow, exact camera: an orbit, a push-in, a macro slide. One move per shot.",
      "A rhythm cut to music: reveal, details, the whole thing.",
      "When the exact shape matters more than atmosphere, build it in 3D and render it instead of drawing it.",
    ],
    "The product changing between shots, busy sets, people, fast cuts, a label that melts when it moves.",
    ["the product is the same in every shot", "each shot shows one thing about it", "the last shot shows it whole"]),
  c("film", "reel", "Short for a feed",
    "a vertical short made to be watched to the end and shared: a trend, a moment, a small joke, a tip",
    [
      "The first second: the most surprising frame of the piece, already moving, with the point visible.",
      "One idea, one turn: set-up, then the twist or the payoff, then out. Under 20 seconds unless the idea needs more.",
      "Readable with the sound off: the picture tells it, with a few big words on screen only where needed.",
      "9:16, the subject in the middle two thirds, clear of the interface at the top and bottom.",
      "An ending that loops or lands on the strongest frame.",
    ],
    "A slow opening, an establishing shot nobody asked for, a logo first, three ideas, small text.",
    ["the first shot is already the point", "it makes sense with the sound off", "it ends on its strongest moment"]),
  c("film", "story", "Short story film",
    "a small story with someone in it: a moment between people, a memory, a fable, a scene",
    [
      "Whose story, what they want, what is in the way, and how they are different at the end. One person to follow.",
      "The fewest places and people that tell it: one or two of each.",
      "Shown, not told: what a face, a hand, an object does. Dialogue only where a look cannot do it.",
      "A visual motif that returns changed: an object, a colour, a framing.",
      "Shot sizes that follow the feeling: wide for alone, close for the decision.",
    ],
    "A plot summary in voice-over, a twist with no set-up, a new character every shot, an ending that explains itself.",
    ["there is one person the film follows", "something has changed for them by the end", "the same people and place stay the same throughout"]),
  c("film", "explainer", "Explainer or how-to",
    "a film that teaches: how a thing works, the steps to do something, what a service is",
    [
      "What the viewer can do or understand afterwards that they could not before. One thing.",
      "Three to five steps, each a shot that shows the step being done, in order.",
      "Narration carries the words; the picture shows exactly what is being said at that moment.",
      "Plain, bright, consistent look: same hands, same table, same angle family, so only the step changes.",
      "A first shot that shows the finished result, and a last that returns to it.",
    ],
    "Narration ahead of the picture, steps skipped, fine hand work in close-up that the tools smear, on-screen paragraphs.",
    ["each step is shown as it is said", "the steps are in a workable order", "the finished result is seen"]),
  c("film", "talking", "Someone speaking to camera",
    "a person talks to the viewer: a greeting, a testimonial, an announcement, a message",
    [
      "Who is speaking and to whom, and the one thing they want the viewer to do or feel.",
      "The lines as people speak them: short sentences, their language as it is spoken, said in under the length asked.",
      "A medium-close frame at eye level so lips can be matched; one place behind them that says who they are.",
      "Cutaways to what they speak about, so no single take runs long.",
      "The same face and voice throughout, from a reference sheet.",
    ],
    "Long takes, a wide shot of someone speaking, a real person's likeness, lines too long for the shot.",
    ["the speaker is the same person throughout", "the lines fit the shots they are in", "what they ask of the viewer is clear"]),
  c("film", "music-video", "Music video or visual to a track",
    "pictures cut to a song, a beat or a mood of music",
    [
      "The feeling of the track in one image, and a visual world built from it: a place, a colour, a kind of motion.",
      "A performer or a figure to return to, and two or three set-ups to cut between.",
      "Cuts and moves on the beat; slower shots in the verse, more of them in the chorus.",
      "Motion in every shot: wind, light, a walk, the camera.",
      "A look pushed further than a drama would dare: bolder colour, harder light, texture.",
    ],
    "A literal illustration of each lyric, a story that needs dialogue, static shots, lip-sync in wide shots.",
    ["every shot has movement in it", "the look is one world from first shot to last", "the figure it returns to stays the same"]),
  c("film", "trailer", "Trailer or teaser",
    "a film that promises something bigger than itself: a launch, an event, a channel, a story to come",
    [
      "The question it leaves in the viewer's mind, and what is withheld to leave it there.",
      "Escalation: quiet and wide first, then closer and faster, then a stop.",
      "Fragments, not scenes: each shot one striking image; black between them is allowed.",
      "Few words, as title cards or a single line of voice; the name and the date last.",
      "Sound leads: a rising tone, hits on the cuts, silence before the title.",
    ],
    "Explaining everything, an even pace, long dialogue, ending on anything but the name.",
    ["it builds: later shots are closer or faster than earlier ones", "it ends on the name or the date", "it does not give away its ending"]),
  c("film", "mood", "Mood piece or loop",
    "a feeling of a place or a moment with nothing to follow: an ambient loop, a background, an establishing shot, b-roll",
    [
      "The one sensation: rain on glass, a slow dawn, a quiet room. Named exactly.",
      "One or two shots, long and slow; the atmosphere does the moving.",
      "Light and weather as the subject: time of day, what is in the air.",
      "A camera that barely moves: a slow push, a drift, or still.",
      "A first and last frame close enough to loop when a loop was asked for.",
    ],
    "People doing things, cuts, events, a story sneaking in.",
    ["something in the air or the light is moving", "nothing happens that needs explaining", "when a loop was asked for, the end matches the start"]),
  c("film", "titles", "Titles or motion graphics",
    "moving type and shapes: a logo sting, an intro, a title sequence, a lower third",
    [
      "The few words, exact, and the moment each is read.",
      "One motion idea that comes from the name or the mark: it assembles, is revealed by light, is written.",
      "Short: two to six seconds for a sting, with the mark still and readable for the last second or more.",
      "Flat or dimensional: built in 3D when it must be exact and crisp; drawn when it is painterly.",
      "Two colours and one typeface.",
    ],
    "Letters that morph or misspell, the mark never settling, effects for their own sake.",
    ["the words are spelled exactly and held still long enough to read", "the motion is one idea", "it ends on the finished mark"]),

  // ---- 3D ---------------------------------------------------------------------------------------------------------------------------
  c("scene", "product-hero", "Product render",
    "a product built in 3D for one perfect still: a hero image, packaging, a thing that does not exist yet",
    [
      "Its real dimensions and the profile that defines it: turned on a lathe if it is round, extruded if it has a section, the person's own model if they gave one.",
      "Materials as the factory would name them: glass with thickness, brushed metal, soft-touch plastic; the label as their own image, never redrawn.",
      "A studio mood chosen for the material: low-key with strip reflections for glass and metal, high-key for white goods and cosmetics.",
      "A long lens, the camera fitted to the product, a shallow plane of focus on the label or the leading edge.",
      "A stage with one idea: a plinth, a reflective floor, a few small things of its world scattered. Never more.",
    ],
    "Guessed proportions, a flat grey look, props bigger than the product, a wide lens bending it, text on it that was not given as an image.",
    ["its proportions are those of the real thing", "its material reads as what it is, with a clean reflection", "it is the first thing the eye lands on"]),
  c("scene", "turntable", "Turntable or product move",
    "a thing shown from all sides or revealed by a camera move",
    [
      "What is seen at the start, what is revealed on the way, where it rests: a full orbit to inspect, a part orbit or a rise to reveal.",
      "Slow and even: a full turn takes six seconds or more; the move eases in and out.",
      "The camera fitted to the whole thing for the whole move, so nothing leaves the frame.",
      "Light that changes as it turns: a strip or a rim the surface passes through.",
      "A ground that holds it: a soft shadow or a reflection.",
    ],
    "A turn too fast to see, the object drifting out of frame, flat even light that makes a turn pointless.",
    ["the whole thing stays in frame through the move", "the move is slow and steady", "the light shows the form as it turns"]),
  c("scene", "object", "Model to take away",
    "a 3D model the person will use elsewhere: a prop for a game, a print, a part, an asset for their own scene",
    [
      "Real size in metres and the right way up, standing on the ground at the origin.",
      "Built from its real parts, each named for what it is; round things turned, sections extruded.",
      "Shape over shading: what leaves in the file is the geometry and plain materials, not the patterns of the render.",
      "Neutral studio light and a three-quarter view that explains the shape.",
      "As much detail as the use needs: a print needs thickness and no floating parts; a game prop needs few faces.",
    ],
    "Parts floating apart, paper-thin walls on something to be printed, scale left at a guess, a moody render that hides the shape.",
    ["its parts join and it stands on the ground", "the shape reads clearly from the view shown", "its proportions are believable for its real size"]),
  c("scene", "character", "Character or creature",
    "a figure: a mascot, a toy, a robot, an animal, a monster",
    [
      "A stylised form that shapes can carry: a toy, a robot, a low-poly animal, a mascot. Not a realistic human.",
      "The silhouette first: proportions pushed (big head, short legs, long arms) so it reads in shadow.",
      "A skeleton with flesh on it for anything organic; turned and boxed parts for anything manufactured.",
      "A pose with a line of action and a tilt of the head, standing on the ground.",
      "Two or three colours, one material idea, eyes that catch a light.",
    ],
    "Attempting skin, hair or a real face; a stiff symmetric pose; limbs that do not meet the body.",
    ["its silhouette reads as what it is", "its parts join", "it has a pose, not a stance"]),
  c("scene", "environment", "Landscape or exterior",
    "an outdoor place: a valley, a coast, a street, a planet",
    [
      "Three depths: something near to look past, the subject in the middle distance, something far to give scale.",
      "The hour as the mood: golden hour for warmth and long shadows, blue hour for calm, overcast for sadness, night for threat.",
      "Terrain shaped for the camera: flat where things stand, rising at the edges, never a bowl of noise.",
      "Life by scatter: trees, rocks, grass in their hundreds, denser near, sparser far, never in rows.",
      "One thing that is the point: a cabin, a tower, a figure, a road leading the eye to it.",
      "Air: a little haze outdoors gives distance.",
    ],
    "Everything at one distance, the camera inside a tree, a featureless ground, a noon sun from overhead for no reason.",
    ["there is a near, a middle and a far", "one thing is clearly the subject", "the light says an hour of the day"]),
  c("scene", "interior", "Room or set",
    "an indoor place built to be looked into: a room, a shop, a stage, a set for a shot",
    [
      "Three walls and a floor, open towards the camera, at real dimensions: a 2.7 metre ceiling, an 80 centimetre table.",
      "Where the light comes from and why: a window cut in a wall, a lamp on a desk, a doorway; one motivated key.",
      "The few things worth building properly, and where the eye goes among them.",
      "A camera at a height someone would stand or sit at, with something near the lens.",
      "A mood named for the story: noir, candle, neon, or plain daylight.",
    ],
    "A room with no source of light, furniture at guessed sizes, everything against the walls, a camera at the ceiling.",
    ["the light has a source that can be seen or understood", "the furniture is at believable sizes", "the eye has one place to go"]),
  c("scene", "architecture", "Architectural view",
    "a building or a designed space shown as a proposal: a house, a facade, a pavilion",
    [
      "The dimensions as given, or standard ones (3 metre storeys, 2.1 metre doors, 90 centimetre sills); nothing by eye.",
      "The massing first, then openings cut into it, then the one or two details that carry the design.",
      "An eye-height camera, verticals kept vertical, a 24 to 35mm lens.",
      "Honest materials: concrete, timber, glass, brick; a person or a tree for scale.",
      "A calm sky and a low sun raking the facade, or dusk with the interior lit.",
    ],
    "Floating volumes, windows painted on rather than cut, no scale reference, a dramatic angle that distorts the building.",
    ["vertical lines are vertical", "there is something that gives the scale", "openings are cut into the walls"]),
  c("scene", "motion-design", "Motion design or abstract",
    "shapes arranged or moving for their own beauty: a pattern, a loop, a background, a satisfying animation",
    [
      "One rule that generates it: a spiral, a wave, a grid that turns, a stack that grows. Written as a formula, repeated in the hundreds.",
      "One variation along the rule: size, colour, turn or height changing from first to last.",
      "Two or three colours and one material, lit softly with one accent.",
      "A camera that is still or moves once, slowly; for a loop, a move that returns to where it began.",
      "Depth of field or haze so near and far separate.",
    ],
    "Randomness with no rule, ten colours, a busy camera on a busy subject.",
    ["there is a visible rule to the arrangement", "something varies steadily along it", "the palette is three colours or fewer"]),
  c("scene", "simulation", "Things that fall, pile or drape",
    "the point is physics: coins pouring, blocks toppling, a cloth settling over a form",
    [
      "What moves, what it lands on, and the frame where it is most alive (mid-fall for a still, the settle for a film).",
      "Many small rigid things from one object by repeat, starting above, apart from each other; or one cloth with enough faces to fold.",
      "A catcher with real thickness: a bowl, a floor, a table.",
      "A camera low and close to the landing, a hard key so every piece throws a shadow.",
      "Seconds enough for it to finish: two or three for a fall, more for cloth.",
    ],
    "Asking for liquid, smoke or fire; pieces starting inside each other; a camera so far that the pieces are dots.",
    ["the pieces have come to rest on something, or are caught mid-fall, as asked", "nothing passes through anything else", "the individual pieces can be seen"]),
  c("scene", "title-3d", "3D lettering or logo",
    "words or a mark given depth, material and light",
    [
      "The exact words, or the person's own mark as an image or a model; a typeface weight that survives extrusion (bold).",
      "A material that says the brand: gold, chrome, glass, concrete, neon.",
      "Light as the idea: a strip sliding over metal, a glow in haze, a hard shadow on a wall.",
      "Straight on or slightly below, long lens, fitted to the words.",
      "A move, if any, that ends square on and still.",
    ],
    "Misspelling, thin type, an angle so steep the word cannot be read, three materials.",
    ["the words are spelled exactly and can be read", "the material reads as what it is", "the lettering fills the frame comfortably"]),
  c("scene", "previs", "Blocking a shot",
    "a rough 3D layout to plan a real or generated shot: where things are, where the camera goes",
    [
      "Truth of space over finish: real distances, heights and lens, plain shapes standing in for people and things.",
      "The camera exactly as it will be: position, height, lens in millimetres, the move with its timing.",
      "The frame the film will be in.",
      "Even, plain light, so nothing hides.",
      "Stand-ins at human size (1.7 metres) named for who they are.",
    ],
    "Time spent on materials, a lens chosen for looks, stand-ins at guessed sizes.",
    ["the camera's height, lens and move are as asked", "stand-ins are at human size", "everything in the shot can be seen"]),
  c("scene", "diagram", "Technical or exploded view",
    "a thing shown to be understood: an exploded view, a cutaway, parts laid out",
    [
      "The parts that matter, each a separate named object, pulled apart along one axis in the order they assemble.",
      "Even spacing; nothing hidden behind anything else.",
      "An orthographic or long-lens three-quarter view; high-key, shadowless enough to read.",
      "One colour per kind of part, or all neutral with one accent on the part in question.",
      "A cut through the body when the inside is the point.",
    ],
    "Perspective that hides parts, dramatic shadow, parts overlapping, decoration.",
    ["each part is separate and visible", "the parts are in assembly order along one line", "the light leaves nothing in shadow"]),
];

/** What a request that fits none of the pages is asked instead: the same questions every page answers. */
export const OPEN =
  "It is none of the crafts listed. Reason it out from first principles, as its own trade would: what is it for and what does a finished one "
  + "look like where such things are shown; where the eye must land first; what has to be exact and what is free; the fewest elements "
  + "that carry it; how it is lit and framed for that purpose; and what ruins one of these. Borrow from the nearest listed craft only what "
  + "truly applies.";

const BY_ID = new Map(CRAFTS.map((x) => [`${x.kind}:${x.id}`, x]));

export function craftsFor(kind: Kind): readonly Craft[] {
  return CRAFTS.filter((x) => x.kind === kind);
}

/** The page for a craft of this kind, or null for "open" and for an id that is not one of this kind's. */
export function craftOf(kind: Kind, id: string | null | undefined): Craft | null {
  return (id && BY_ID.get(`${kind}:${id}`)) || null;
}

/** One line a craft: what the light treatment is shown, where the pages themselves would cost more than the answer. */
export function craftIndex(kind: Kind): string {
  return craftsFor(kind).map((x) => `${x.id}: ${x.when}`).join("\n");
}

/** A craft's whole page as text: what the deep treatment reasons with, and (one page only) what a maker is told afterwards. */
export function craftPage(x: Craft): string {
  return [`${x.id} (${x.name}): ${x.when}.`, ...x.decide.map((d) => `  - ${d}`), `  Ruined by: ${x.avoid}`, `  A finished one shows: ${x.shows.join("; ")}.`].join("\n");
}
