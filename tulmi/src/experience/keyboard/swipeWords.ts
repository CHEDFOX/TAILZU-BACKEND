/**
 * More words for swipe typing (kb.swipe.extraWords), past the core list and the Hinglish in experience/appLists.ts: the everyday
 * words those leave out. Sent only to people who turned swiping on. A swipe is matched to a list, so a word that is on none can
 * only come from the phone's own dictionary, which offers it last.
 */
const words = (s: string): string[] => s.trim().split(/\s+/);

export const SWIPE_MORE_WORDS: readonly string[] = words(`
  every everyone everything something someone anything anyone nobody somewhere anywhere everywhere already always never often
  sometimes usually almost enough again against during without within between through under above below behind inside outside
  across along near far away until since while whether either neither however although unless whose whom why
  long short quick quickly slow slowly fast easy easily difficult simple clear clearly full empty hot cold warm wet dry clean dirty
  light dark heavy soft loud quiet busy tired hungry thirsty sick fine ready wrong true false certain special normal strange funny
  beautiful pretty cute sweet amazing perfect excellent interesting boring serious careful dangerous safe expensive cheap rich poor
  sad angry upset worried excited proud lucky afraid scared glad lonely crazy smart stupid honest kindly
  red blue green yellow black white orange pink brown purple grey
  zero three four five six seven eight nine ten hundred thousand million half double once twice second third last final
  january february march april june july august september october november december spring summer autumn winter evening afternoon
  noon midnight yesterday daily weekly monthly date calendar birthday anniversary holiday festival wedding
  mom dad brother sister son daughter husband wife uncle aunt cousin grandmother grandfather parents baby kid kids boy boyfriend
  girlfriend couple neighbour guest boss manager client customer colleague employee doctor nurse driver lawyer engineer designer
  developer writer artist police officer owner partner leader director founder
  head hair ear nose mouth tooth teeth neck shoulder arm finger leg foot feet knee back heart stomach skin blood pain fever cough
  medicine tablet hospital clinic appointment treatment exercise sleep rest dream
  bread rice egg eggs milk butter cheese meat chicken fish fruit apple banana mango vegetable salad soup pizza burger sandwich
  cake chocolate sugar salt oil spice tea juice beer wine breakfast snack meal menu restaurant cafe kitchen plate glass cup bottle
  bed bedroom bathroom chair table floor wall window roof stairs garden gate building apartment flat hotel shop store market mall
  bank station airport bus train plane flight taxi bike road street corner bridge parking traffic ticket seat luggage passport trip
  travel journey vacation map address location direction left north south east west
  phone mobile laptop computer screen keyboard mouse camera battery charger internet network signal website email password login
  account app apps update download upload file folder document photo picture video music song movie film channel link code data
  online offline settings notification reminder alarm backup print scan copy paste delete save search
  price cost bill payment cash card credit debit loan rent salary budget discount sale order delivery refund invoice receipt
  account balance transfer amount total tax insurance profit loss investment
  office project task deadline report presentation document plan planning schedule agenda proposal contract agreement deal
  interview resume application position department company customer feedback review approval support request response solution
  process quality design product marketing sales strategy target goal growth launch release version feature bug fix test
  english hindi language letter sentence paragraph page chapter title note notes answer example exam class lesson college
  university degree course training teacher homework subject science math
  accept agree allow answer apologize apply approve arrange arrive attach attend avoid book borrow break breathe brush burn cancel
  carry catch celebrate change charge chat check choose climb close collect compare complete confirm connect contact cook cost count
  cover cross cry dance decide deliver describe discuss drive drop earn eat enjoy enter explain fail feed fight figure fill finish
  fit fix fly forget forgive forward gather guess hang hate hide hire hit hope hug hurry hurt imagine improve increase inform
  invite join joke jump kick kiss knock know laugh lend lie lift listen lock manage marry matter mention mind miss mix need notice
  order own pack paint park pass pick plan point post practice prefer prepare press prevent promise protect prove pull push quit
  raise receive recommend record reduce refuse relax repair repeat replace reply return ride ring rush sell separate share shop
  shout shower sign sing skip smell smile smoke solve sort sound spell steal stick suggest suppose surprise swim taste teach tell
  thank throw tie touch travel trust turn type use visit vote wake warn wash waste wear wish wonder worry wrap
  asked became began bought broke brought built called came caught chose cooked cried decided did done drank drew drove eaten fell
  felt finished forgot forgotten found gave given gone got heard helped kept knew known laughed left lent liked listened lived
  looked lost loved met missed moved needed opened paid passed picked planned played read received replied ran saved seen sent
  shared showed slept sold spent spoke started stayed stopped taken talked taught told took tried turned used waited walked wanted
  watched went woke won wore worked worried written wrote
  asking bringing building buying changing checking cleaning cooking doing drinking driving eating falling feeling finding
  finishing getting giving happening having hearing helping hoping joining keeping learning leaving listening living looking losing
  loving making moving opening paying planning playing reading running saying seeing selling sending showing sitting sleeping
  speaking spending standing starting staying studying taking talking telling thinking trying turning using visiting waiting walking
  wanting watching wearing wondering writing
  welcome congratulations congrats good goodnight goodbye bye hey hi dear regards sincerely cheers wow oops lol omg btw asap fyi
  please thankyou absolutely exactly totally honestly basically literally especially finally recently currently immediately
  suddenly soon instead anyway besides therefore otherwise perhaps quite rather pretty less least more much many several both
  each every other others another such own same similar different various main important necessary possible available
  hope sorry excuse pardon problem worries matter reason chance choice decision opinion advice advantage difference
  experience knowledge skill ability attention interest respect trust relationship situation condition environment weather rain
  snow wind storm sun moon star sky sea river lake mountain forest tree flower grass dog cat bird animal
  they'd they'll they've we'll we've we'd you'll you've you'd he's he'll she's she'll it'll there's here's who's let's doesn't
  haven't hasn't hadn't aren't weren't wouldn't i'd that'll how's where's
`);
