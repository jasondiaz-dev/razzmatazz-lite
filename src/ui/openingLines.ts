import type { RazzLookId } from './scenes/razz';

export type Who = 'razz' | 'telk';
export interface Say { who: Who; text: string }
export interface Option { text: string; set: string; log: string; reply: string[] }
export type Item = Say | { ask: Option[] };

/** The call, in Telk's voice: fussy, formal, and frightened of something he does not name. */
export const CALL = (look: RazzLookId): Item[] => call(look === 'f' ? 'Rasputina' : 'Rasputin');

export const call = (fullname: string): Item[] => [
  { who: 'telk', text: "Oh! Oh, good, you're there. I was about to give up and try again at a civilised hour. Good morning. I do apologise for calling so early. I know it's barely six where you are, and I can see I've got you out of bed." },
  { who: 'telk', text: "My name is Ambrose Telk. I'm a lawyer, with Telk and Marrow. We look after wills and estates, and I'm afraid that is why I'm calling, though I'd like to do this properly and in order, if you'll bear with me." },
  { who: 'telk', text: "First I have to be certain I've reached the right person. The form insists that I read the name exactly as it is filed, so forgive me, and please don't take it personally." },
  { who: 'telk', text: `${fullname} Vann?` },
  { who: 'razz', text: "Razz. Just Razz, please. The only person who ever used the long version was my mother, and she saved it for when I'd broken something. What does a lawyer want with me at this hour?" },
  { who: 'telk', text: "Razz. Yes, of course. I'll make a note of it, so that nobody at the firm makes the same mistake. One more question and then I'll explain myself, I promise. You are the Razz Vann who holds courier licence four-four-nine?" },
  { who: 'razz', text: "That's me. Four-four-nine, and I've never lost a parcel yet. Dented one or two. If one of my customers has decided to sue me over a dent, Mr Telk, could it please wait until after breakfast?" },
  { who: 'telk', text: "Sue you? No, no, goodness, nobody is suing anybody. This has nothing to do with your work at all. I rather wish it had, that would be a much easier call to make. I'm afraid I have bad news about your family." },
  { who: 'telk', text: "It's your uncle, Corwin Vann. He died nine days ago at Outpost Korrex. I'm so very sorry. I only met him a handful of times, but he was the sort of client one remembers, and I'm sorry to be the one telling you." },
  { who: 'telk', text: "The station's report calls it a docking accident. A clamp failed while his ship was coming in to berth, and that, I'm afraid, is very nearly everything the report says." },
  {
    ask: [
      { text: "WE HADN'T SPOKEN IN YEARS.", set: 'cold', log: "CORWIN AND RAZZ HADN'T SPOKEN IN YEARS.", reply: [
        "Yes, so he told me, and I don't think he was proud of it. He never stopped asking after you, though. Every year he had me check that your licence was still current, and every year he seemed relieved to hear that it was.",
        "And every year he left his will exactly as it stood. He crossed out a good many names in the time I knew him, you understand. Yours is the only one he never touched.",
      ] },
      { text: 'HE WAS FAMILY. WHAT HAPPENED?', set: 'warm', log: 'RAZZ TOOK THE NEWS OF CORWIN HARD.', reply: [
        "I wish I could tell you more than I can. The whole report comes to half a page, and most of that is the date and the berth number. A clamp failed, his ship was under it, and there the report stops.",
        "I did ask them whether it was quick, because it seemed to me that somebody in the family would want to know. Nobody at Korrex could tell me. Or perhaps nobody there cared to tell a lawyer. I couldn't say which.",
      ] },
      { text: 'A DOCKING ACCIDENT? CORWIN?', set: 'doubt', log: "RAZZ DIDN'T BELIEVE IN THE DOCKING ACCIDENT.", reply: [
        "I thought much the same, if I'm honest. Thirty years a pilot, and he is killed bringing his own ship in to dock? So I called Korrex myself and asked for the full report, thinking there must be more of it.",
        "They read me the same two lines over again. Then they asked for my name, and where I was calling from, and who had asked me to look into it. I, ah. I told them I would call back, and I haven't.",
      ] },
    ],
  },
  { who: 'telk', text: "Now, the will, which is the reason I'm allowed to bother you at this hour. I should say plainly that your uncle owed a good deal of money to a good many people, so please don't picture a fortune." },
  { who: 'telk', text: "Once his debts are paid there is a small sum left over, and that comes to you. There is also one sealed case, which he kept aboard his ship and named separately in the will. That is yours as well." },
  { who: 'telk', text: "The case went out by bonded courier last night. I have the receipt in front of me, and it says the case was left at your hatch a little before six this morning. You should be able to see it from where you're sitting." },
  { who: 'razz', text: "I can, it's got a little lamp on it, blinking away at me. Huh. All these years carrying other people's boxes around, and that's the first one anybody ever sent to me." },
  { who: 'telk', text: "There is a card tucked under the strap as well. He put it there himself, and it isn't on my inventory, so I can't tell you what it says. I didn't think it was mine to read." },
  { who: 'telk', text: "He left a single instruction, which is that the case is to stay sealed. I asked whether I ought to put that to you in writing, and he laughed at me. He said you were the last person alive who would need telling." },
  { who: 'razz', text: "He had that much right. I carry them, I don't open them. It's most of the reason people hire me, and the rest of the reason is that I'm cheap." },
  { who: 'telk', text: "Then may I give you some advice? Not as his lawyer, only as someone who has had a peculiar week. Keep that case close to you. And if I were you, I wouldn't tell anyone that you have it." },
  {
    ask: [
      { text: 'YOU SEEM NERVOUS, MR TELK.', set: 'suspicious', log: 'TELK WAS NERVOUS ABOUT SOMETHING, AND RAZZ NOTICED.', reply: [
        "Nervous? Me? No, no, not in the least. It's the hour, that's all. I am never at my best before breakfast, anyone at the firm will tell you so, and I've had a great many forms to get through this week.",
        "Well. I've kept you long enough. Good day, Razz, and I am sorry about your uncle. Do lock your hatch once the case is inside, won't you? It's only sensible, with something valuable aboard.",
      ] },
      { text: 'THANK YOU, MR TELK.', set: 'trusting', log: 'RAZZ TRUSTED THE ESTATE ATTORNEY.', reply: [
        "Oh. Not at all, it's what the firm is for. That is kind of you, though. Most of the people I call at this hour have a few words for me, and \"thank you\" isn't generally among them.",
        "One last thing, Razz, and then I'll let you get on with your morning. If anyone should come to your door asking about that case, you needn't open the hatch to them, whoever they say they are. Good day.",
      ] },
    ],
  },
];

export const GRUMBLE: Say = { who: 'razz', text: "Mmf. No. Go away. It's six in the morning, and everybody I'd actually want to hear from knows better than to call before the coffee's on." };
export const ANSWER: Say = { who: 'razz', text: "Lights. ...Lights! Ow, not that bright. All right, all right, I'm up, you win. Put the call through. And if this is the dock office chasing berth fees again, I paid those. Mostly." };
export const THINK = {
  cold: "Years without so much as a word, and then he sends me a box and a rule about not opening it. That's Corwin all over. ...Fine. Come on, box, you're with me now.",
  warm: "Oh, Corwin. You could have just called, you know. I'd have picked up. I'd have complained about it the whole time, but I'd have picked up. ...All right. Let's see what you sent me.",
  doubt: "A docking accident. People said plenty about Corwin over the years, but nobody ever said he couldn't fly. A man like that doesn't get himself killed parking. ...Come on, box.",
  fallback: "A little money and a sealed case I'm not allowed to open. Well. I've carried stranger things for people I liked a good deal less. Come on, box.",
};
