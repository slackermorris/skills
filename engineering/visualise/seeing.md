# Ways of seeing

Ideas from Bret Victor, turned into things to do with code. Find the difficulty you have now. You do not need the rest.

## You can see the result, but not where it came from

*[Seeing Spaces](https://worrydream.com/SeeingSpaces/).* Building a thing is rarely the hard part. Understanding what it is doing is. A robot that will not move towards a light cannot be fixed with more building tools. You have to get inside its head and see what it sees.

- Collect more than the symptom: the internal state, and what came in from outside.
- Show them together. What did the code see, what did it decide, and what did it do?

## The user has to run the program in their head

*[Learnable Programming](https://worrydream.com/LearnableProgramming/).* The user should not have to imagine what the program did.

- **Show the data, not only the code.** Code is half of it. Put the values beside the lines that made them.
- **Make flow visible, not only tangible.** Moving a slider lets the user study one moment. Leaving a mark for each pass lets them notice that there were seven. Show the whole trail, and let the slider move over it.
- **Show time at more than one size.** Whole requests, and the lines within one.
- **Remove hidden state or show it.** If something outside the function changes what it does, it belongs in the picture.

## The total hides the exception, or the detail hides the pattern

*[Up and Down the Ladder of Abstraction](https://worrydream.com/LadderOfAbstraction/).* Understanding comes from moving between one concrete case and the view of all of them. Staying at either end fails.

- **Step up** by drawing every value of something at once. All of time makes a path. All settings of a parameter make a set of paths, or a curve of one measurement.
- **Step down** by pointing. Every point in a summary should lead to the real moment behind it.
- **Control something before you summarise it.** Choose the values yourself. Random ones hide the reason.
- When a summary has a kink or a jump, take one case from each side of it and compare them closely.
- Check one concrete case regularly. A summary can look sensible when what happened was absurd.

## The user keeps switching back and forth to compare

*[Magic Ink](https://worrydream.com/MagicInk/).* Most software is for learning something, so it is a picture first and a machine second. Every click asks the user to work for what could simply be shown.

- Begin with the user's question, and arrange everything by it. Do not arrange it by how the code or the data happens to be organised.
- Put what must be compared in one view, on one scale, so that the eye does it and not the memory. In a graph of trains by time and distance, you see where they cross.
- Show the spread, and not only the average.
- Make what is secondary quiet, so that it disappears until it is wanted.
- Offer something to operate only when a better picture cannot answer the question.

## The diagram shows the parts, but not what they do

*[Media for Thinking the Unthinkable](https://worrydream.com/MediaForThinkingTheUnthinkable/).* In a circuit diagram each symbol says what a part is. Replace the symbol with a plot of what flows through it, and the diagram shows behaviour.

- Draw the component *as* its data: a queue as its length over time, a cache as what it holds.
- Show every part at once. The interesting one is often not the one you suspected.
- Several views of the same behaviour should share their events, so that pointing at one place identifies it in the others.

## No kind of chart fits

*[Drawing Dynamic Visualizations](https://worrydream.com/DrawingDynamicVisualizationsTalkAddendum/).* Do not begin with chart types. Draw one real item by hand: one request, one lock, one row. Let its ends and its size come from recorded events. Then repeat that drawing for each of the others, and see what pattern appears.

## Trying an idea means starting again

*[Inventing on Principle](https://vimeo.com/906418692).* Creators need an immediate connection to what they make. If a change does not show its effect at once, ideas are lost. In a game, drawing the character's whole path and then changing the jump shows at once which value fits through the gap.

- Hold everything still except one thing, and show the consequence beside it.
- Run the range, and not one guess after another.
- Keep the original in view, and find the first place where the two part.

## There are too many facts to hold

*[The Humane Representation of Thought](https://dynamicland.org/2014/The_Humane_Representation_of_Thought/).* Maps and plots work because they use abilities that people already have: judging place, distance and shape.

- Give each thing one place, and keep it there.
- Make it something that two people can point at while they talk.
