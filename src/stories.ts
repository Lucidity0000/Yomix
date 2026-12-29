import type { Lang } from './types'
export type Story = { id: string; title: string; category: string; text: string; lang: Lang; image?: string }

export const samples: Record<Lang, Story[]> = {
  en: [
    {
      id: 'coast',
      lang: 'en',
      title: 'A Day in Kamakura',
      category: 'Travel journal',
      image: './kamakura.webp',
      text: `Last Saturday, I woke up early and took the train from Tokyo to Kamakura. The morning air was cool, and the sky was a clear, deep blue.

As soon as I stepped out of the station, I could smell the sea. I walked down a quiet street lined with small shops and old wooden houses.

On the way to the beach, I stopped at a little café for a cup of coffee. The owner smiled and told me about a beautiful spot to watch the sunset.

After lunch, I took a walk along the coast. A group of children were playing by the water. Overhead, a black kite circled slowly, watching for a chance to steal a bite of someone’s sandwich.

I spent the afternoon exploring a temple in the hills. A local artist was sitting on the stone steps, drawing the flowers in a small notebook. We talked for a while about the colors of the hydrangeas and how they change with the rain.

By the time I reached the beach again, the sun was almost gone. I made it in time to see the last sliver of orange disappear behind the mountains. A little green train rattled past, its windows bright against the darkening sky.

On the ride home, I found a little sand in my shoes. I decided to leave it there until tomorrow.`,
    },
    {
      id: 'train',
      lang: 'en',
      title: 'The Wrong Direction',
      category: 'Daily life',
      text: `I ran all the way to the platform. I made it in time! Only after I got on did I realize I was going in the wrong direction.`,
    },
    {
      id: 'ramen',
      lang: 'en',
      title: 'A Table for Two',
      category: 'Food',
      text: `My friend and I were walking home after work when we found a small ramen shop near the station. Outside, a line of people waited in the rain.

The owner smiled at us from behind the counter. I ordered ramen with an egg, and my friend asked for rice and tea. The soup was hot and delicious.

We talked about work, our families and our plans for the weekend. By the time we finished dinner, the rain had stopped. We decided to walk home together.`,
    },
    {
      id: 'meet',
      lang: 'en',
      title: 'Monday at the Office',
      category: 'Work',
      text: `When I opened my computer this morning, I found an email from my boss. Our meeting had been moved to the afternoon. I had time to finish the report before lunch!

At the office, my colleague and I discussed the project. We had to make a decision about the schedule. It’s not easy to meet a deadline when the requirements keep changing.

Tomorrow we’ll share our plan with the team. I hope we can make it in time.`,
    },
  ],
  zh: [
    {
      id: 'coast',
      lang: 'zh',
      title: '鎌倉一日遊',
      category: '旅行日記',
      image: './kamakura.webp',
      text: `上星期六，我一大早就起床，從東京搭火車到鎌倉。早上的空氣很涼爽，天空藍得像一片海。

一走出車站，我就聞到海的味道。我沿著安靜的街道慢慢走，兩旁有許多小店和老木屋。

在去海邊的路上，我停下來喝了一杯咖啡。老闆微笑著告訴我，有一個看夕陽很漂亮的地方。

吃完午餐，我沿著海岸散步。小朋友在海邊玩水，天空中有一隻老鷹盤旋著。

下午，我到山上的寺廟走走。在石階上遇到一位當地的畫家，他正在畫花。我們聊起雨後的繡球花，還有花的顏色是怎麼變的。

回到海邊的時候，太陽快下山了。還好趕上了！回家的路上，我才發現鞋子裡還有一點沙子。`,
    },
    {
      id: 'train',
      lang: 'zh',
      title: '搭錯車了',
      category: '日常生活',
      text: '我一路跑到月台。趕上了！上車後才發現，方向反了。',
    },
    {
      id: 'ramen',
      lang: 'zh',
      title: '兩碗拉麵',
      category: '美食',
      text: `下班後，我和朋友在車站附近發現一家小小的拉麵店。雖然在下雨，店外還是有很多人在排隊。

我點了一碗拉麵，加了一顆蛋。朋友還點了白飯和茶。熱熱的湯很好喝，麵也很好吃。

我們聊著工作、家人，還有週末的計畫。吃完晚餐，雨已經停了，我們決定一起走路回家。`,
    },
    {
      id: 'meet',
      lang: 'zh',
      title: '星期一的辦公室',
      category: '工作',
      text: `今天早上打開電腦，發現主管寄了一封電子郵件給我。會議改到下午了，這樣午餐前就可以寫完報告了！

到了辦公室，我跟同事討論了這次的計畫。因為時程一直變動，要在期限內完成並不容易。

明天我們要跟團隊分享新的想法。希望還來得及。`,
    },
  ],
}
