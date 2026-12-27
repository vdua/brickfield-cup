---
week: 5
created: 2026-12-27
---

# Week 5: Factors, multiples and divisibility

## This week
Number theory questions in SASMO look different on the surface (bags of sweets, bells ringing, a missing digit) but almost all of them come down to five tools: counting factors, HCF, LCM, divisibility rules and remainders. The habit to build is **name the tool before calculating.** The usual mistake is listing numbers one by one (all the multiples, all the factors) when a short rule gets there faster and without missing any.

The three questions he should ask every time:
1. Is this about splitting into equal groups (HCF) or meeting again (LCM)?
2. Is there a divisibility rule that answers it without dividing?
3. If there is a remainder, what is the number short of, or past, a multiple?

This guide was written from `docs/sasmo-plan.md`, not from book pages. Match the examples to the book chapter you use before teaching.

## Concepts

### Counting factors
- **Idea:** Write the number as primes. Add 1 to each power and multiply. A number with exactly 3 factors is always the square of a prime (4, 9, 25, 49, …).
- **Ask:** "What is it made of in primes? What are the powers?"
- **Trap:** Listing factors by hand and missing a pair, or counting a square root twice.
- **Example:** 72 = 2 × 2 × 2 × 3 × 3 = 2³ × 3². Add 1 to each power: 4 × 3 = **12 factors**.

### HCF and LCM
- **Idea:** HCF is the biggest number that divides both. LCM is the smallest number both divide into. For two numbers, HCF × LCM = the two numbers multiplied.
- **Ask:** "Are we cutting into the biggest equal groups with nothing left (HCF), or waiting until things line up again (LCM)?"
- **Trap:** Using LCM for a "biggest equal bags" question, or just multiplying the numbers to get the LCM.
- **Example:** 24 and 40. 24 = 2³ × 3, 40 = 2³ × 5. HCF takes the shared part: 2³ = **8**. LCM takes everything once: 2³ × 3 × 5 = **120**. Check: 8 × 120 = 960 = 24 × 40.

### Divisibility rules
- **Idea:** 2, 5, 10: last digit. 4: last two digits. 8: last three digits. 3 and 9: digit sum. 6: both 2 and 3. 11: alternate add and subtract the digits; the result must be 0 or a multiple of 11.
- **Ask:** "Which rule checks this without dividing?"
- **Trap:** Using the digit sum for 4 or 8, or forgetting that a number divisible by 12 must pass both the 3 rule and the 4 rule.
- **Example:** Which digits can fill 7□2 so it is divisible by 12? For 4, □2 must be 12, 32, 52, 72 or 92, so □ is odd. For 3, 7 + □ + 2 must be a multiple of 3, so □ is 0, 3, 6 or 9. Both: **3 or 9** (732 and 792).

### Remainders
- **Idea:** The remainder after dividing by 9 (or 3) equals the remainder of the digit sum. If several remainders are each the same amount short of the divisor, the number is a common multiple minus that amount.
- **Ask:** "Is each remainder one short (or two short) of its divisor?"
- **Trap:** Adding the remainders up, or forgetting that "short by 1" means subtract 1 from the LCM, not add.
- **Example:** Smallest number with remainders 4, 5 and 6 when divided by 5, 6 and 7. Each is 1 short. LCM of 5, 6, 7 is 210, so **209**.

### Counting multiples
- **Idea:** How many multiples of k from 1 to N: divide N by k and drop the remainder. For "divisible by a or b", add both counts and take away the overlap (the multiples of their LCM).
- **Ask:** "Which numbers did we count twice?"
- **Trap:** Forgetting to take away the overlap, or using a × b as the overlap when a and b share a factor.
- **Example:** 1 to 200 divisible by 3 or 4. Multiples of 3: 66. Multiples of 4: 50. Both (multiples of 12): 16. 66 + 50 − 16 = **100**.

## Saturday script
### Worked examples (2–3, with him)
1. Factors of 72 (answer 12). Then ask which number under 50 has exactly 3 factors and is the biggest (49).
2. HCF and LCM of 24 and 40 (answers 8 and 120). Ask him to tell you a "bags" story for the HCF and a "bells" story for the LCM.
3. Remainders 4, 5, 6 by 5, 6, 7 (answer 209). Ask what changes if the remainders were 3, 4, 5 (2 short each: 208).

### Guided practice (he does these, you check)
1. What is the HCF of 42 and 56? [14]
2. What is the LCM of 10 and 15? [30]
3. How many factors does 60 have? [12]
4. Which digit goes in the box so that 6□4 is divisible by 9? [8]
5. What is the remainder when 500 is divided by 9? [5]
6. How many numbers from 1 to 50 are divisible by 2 or by 7? [29]
7. 48 red beads and 72 blue beads go into identical bags with nothing left over. What is the largest number of bags? [24]
8. Two buses leave the stop every 10 and every 15 minutes. Both leave at 8:00 am. When do they next leave together? [8:30 am]
9. What is the smallest number greater than 1 that leaves remainder 1 when divided by 2, 3, 4 and 5? [61]
10. Which digit goes in the box so that 3□5 is divisible by 11? [8]

## Watch for
- Listing all the multiples of two numbers to find the LCM: fine for small numbers, slow past 20. Push the prime method.
- Mixing up HCF and LCM in word problems: make him say "groups" or "together again" out loud first.
- The 11 rule: he should start from the left digit with a plus sign and alternate.

## Book and links
